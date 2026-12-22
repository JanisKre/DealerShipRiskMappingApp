import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "@renderer/locales/en.json";

/**
 * An ⓘ text with a placeholder the caller does not pass shows "{{name}}" to
 * the user. Every use of an info topic must name the values of its texts.
 */
const info = en.dashboard.info as unknown as Record<string, unknown>;
const ROOT = join(process.cwd(), "src/renderer/src/components");

function placeholders(value: unknown): Set<string> {
  return new Set(
    [...JSON.stringify(value ?? "").matchAll(/\{\{(\w+)\}\}/g)].map(
      (m) => m[1],
    ),
  );
}

describe("values of the info texts", () => {
  const uses = readdirSync(ROOT, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"))
    .flatMap((file) => {
      const source = readFileSync(join(ROOT, file), "utf8");
      return [...source.matchAll(/\btopic(?:=|: )"(\w+)"/g)].map((m) => {
        // The values stand right after the topic, or in a variable.
        const near = source.slice(m.index, m.index + 700);
        return {
          file,
          topic: m[1],
          near: /\bvalues=\{\w+[(}]/.test(near) ? source : near,
        };
      });
    });

  it("finds the info topics", () => {
    expect(uses.length).toBeGreaterThan(10);
  });

  it("passes every placeholder", () => {
    const missing = uses.flatMap(({ file, topic, near }) => {
      const texts = info[topic] as Record<string, unknown> | undefined;
      const names = placeholders([texts?.what, texts?.how, texts?.limits]);
      return [...names]
        .filter((name) => !new RegExp(`\\b${name}\\b`).test(near))
        .map((name) => `${file}: ${topic}.{{${name}}}`);
    });
    expect(missing).toEqual([]);
  });
});
