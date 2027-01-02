/**
 * Coverage of the end-to-end tests, and of all tests together.
 *
 *   node scripts/e2e-coverage.mjs convert <recordings> <lines.json>
 *   node scripts/e2e-coverage.mjs combine <lcov.info> <lines.json>...
 *
 * `convert` turns the recordings of e2e/coverage.ts into the source lines that
 * ran. It needs the build the tests ran on, with source maps
 * (`npm run build:coverage`). `combine` adds these lines to the report of the
 * unit tests and fails below MIN_LINES.
 *
 * Only lines are combined. Which statements, functions and branches a file has
 * is counted in the source by Vitest and in the bundle here, so those figures
 * do not add up; their limits stay with the unit tests (vitest.config.ts).
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * Lines that unit and end-to-end tests cover together, in percent: what CI
 * asks of every change. The owner set it to 80, below what is measured; the
 * limits of the unit tests alone are in vitest.config.ts.
 */
export const MIN_LINES = 80;

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const posix = (path) => path.replaceAll("\\", "/");

/** The built file behind a script of the app, or null for any other script. */
export function bundleOf(url, out) {
  if (url.startsWith("app://bundle/"))
    return join(out, "renderer", new URL(url).pathname);
  if (!url.startsWith("file:")) return null;
  const path = fileURLToPath(url);
  return posix(path).startsWith(`${posix(out)}/`) ? path : null;
}

/**
 * The scripts of one recording. A worker that the app stops while it writes
 * leaves half a file: it is left out, and the log says so.
 */
function readRecording(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8")).result;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    console.warn(`left out, not complete: ${path}`);
    return null;
  }
}

/** Source lines that ran, per file under src/. */
export async function linesOfRecordings(folder, out = join(root, "out")) {
  const { convert } = await import("ast-v8-to-istanbul");
  const { parseAst } = await import("vite");
  const bundles = new Map();
  const lines = new Map();
  for (const part of ["main", "renderer"]) {
    const files = readdirSync(join(folder, part));
    if (files.length === 0) throw new Error(`no recordings of ${part}`);
    let mappedScripts = 0;
    for (const file of files) {
      const result = readRecording(join(folder, part, file));
      if (!result) continue;
      for (const { url, functions } of result) {
        const path = bundleOf(url, out);
        if (!path || !/\.c?js$/.test(path)) continue;
        if (!bundles.has(path)) {
          // Helpers of the bundler alone have no source, and so no map.
          const mapped = existsSync(`${path}.map`);
          const code = mapped ? readFileSync(path, "utf8") : "";
          bundles.set(
            path,
            mapped && {
              code,
              ast: parseAst(code),
              sourceMap: JSON.parse(readFileSync(`${path}.map`, "utf8")),
            },
          );
        }
        if (!bundles.get(path)) continue;
        mappedScripts += 1;
        const covered = await convert({
          ...bundles.get(path),
          coverage: { functions, url: pathToFileURL(path).href },
        });
        for (const [source, { s, statementMap }] of Object.entries(covered)) {
          const name = posix(relative(root, source));
          if (!name.startsWith("src/")) continue;
          const ran = lines.get(name) ?? new Set();
          lines.set(name, ran);
          for (const [id, count] of Object.entries(s))
            if (count > 0) ran.add(statementMap[id].start.line);
        }
      }
    }
    if (mappedScripts === 0)
      throw new Error(
        `no source maps for the recordings of ${part}: npm run build:coverage`,
      );
  }
  return Object.fromEntries(
    [...lines]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, ran]) => [name, [...ran].sort((a, b) => a - b)]),
  );
}

/**
 * Lines per file: all that count, those the unit tests ran, and those any test
 * ran. Which lines count is taken from the unit report alone.
 */
export function combineLines(lcov, recorded, base = root) {
  const files = [];
  let ran = new Set();
  for (const line of lcov.split(/\r?\n/)) {
    if (line.startsWith("SF:")) {
      const name = posix(relative(base, resolve(base, line.slice(3))));
      ran = new Set(recorded.flatMap((lines) => lines[name] ?? []));
      files.push({ name, lines: 0, unit: 0, all: 0 });
    } else if (line.startsWith("DA:")) {
      const [number, count] = line.slice(3).split(",").map(Number);
      const file = files[files.length - 1];
      file.lines += 1;
      if (count > 0) file.unit += 1;
      if (count > 0 || ran.has(number)) file.all += 1;
    }
  }
  return files;
}

const sum = (files, key) => files.reduce((total, f) => total + f[key], 0);
const percent = (files, key) =>
  ((100 * sum(files, key)) / Math.max(1, sum(files, "lines"))).toFixed(2);

/** The result as Markdown: per area, and the files with most lines left. */
export function report(files) {
  const areas = Map.groupBy(files, ({ name }) => name.split("/")[1]);
  const row = (name, group) =>
    `| ${name} | ${percent(group, "unit")} % | ${percent(group, "all")} % | ${sum(group, "lines") - sum(group, "all")} |`;
  const open = files
    .map((f) => ({ ...f, left: f.lines - f.all }))
    .filter((f) => f.left > 0)
    .sort((a, b) => b.left - a.left)
    .slice(0, 25);
  return [
    "### Lines covered by unit and end-to-end tests",
    "",
    "| Area | Unit | Unit and end-to-end | Lines left |",
    "| --- | --- | --- | --- |",
    ...[...areas].map(([name, group]) => row(name, group)),
    row("**All**", files),
    "",
    "| Most lines left | Lines left | of |",
    "| --- | --- | --- |",
    ...open.map((f) => `| ${f.name} | ${f.left} | ${f.lines} |`),
    "",
  ].join("\n");
}

async function main([command, ...args]) {
  if (command === "convert" && args.length === 2) {
    const lines = await linesOfRecordings(resolve(args[0]));
    mkdirSync(dirname(resolve(args[1])), { recursive: true });
    writeFileSync(args[1], JSON.stringify(lines));
    console.log(`${Object.keys(lines).length} source files ran`);
  } else if (command === "combine" && args.length >= 2) {
    const files = combineLines(
      readFileSync(args[0], "utf8"),
      args.slice(1).map((file) => JSON.parse(readFileSync(file, "utf8"))),
    );
    const text = report(files);
    console.log(text);
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
    const covered = Number(percent(files, "all"));
    if (covered < MIN_LINES)
      throw new Error(`${covered} % of the lines, at least ${MIN_LINES} %`);
  } else {
    throw new Error("usage: see the top of scripts/e2e-coverage.mjs");
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await main(process.argv.slice(2));
