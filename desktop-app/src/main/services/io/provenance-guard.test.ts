import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { hasProvenanceText, provenanceText } from "@shared/provenance-text";
import { sourceLabel } from "@shared/natcat-catalog";
import {
  describeImagerySelection,
  ImageryGapSchema,
  ImagerySelectionReasonSchema,
  OwnSourceGapSchema,
  type ImagerySelection,
} from "@shared/imagery-sources";
import { BoundarySourceSchema, NAT_CAT_API_PROVIDERS } from "@shared/types";
import { cadastreSourceLine } from "../boundary/cascade-site";
import { SITE_FEATURES } from "../boundary/site-model";

/**
 * Reads the provenance strings out of the services' source and fails when
 * one has no German, English and French text in `shared/provenance-text.ts`
 * (VB-2). Collected are: `limitations`, the `source` and `method` of an
 * evidence record, the boundary cascade's trace and stage reasons, and what
 * the limitation helpers return. Values inside a template are filled with a
 * sample number; a text built from a choice is checked for every branch.
 */

const SRC = resolve(__dirname, "../../..");

/**
 * Evidence that reaches neither a report nor the detail dialog: event and
 * history lookups with panels of their own, and the English agent gateway.
 */
const ELSEWHERE = [
  "main/services/ai/",
  "main/services/hail/hail-history/",
  "main/services/hail/hail-zone-overlay/",
  "main/services/io/",
  "shared/hail-sim.ts",
  "shared/risk-math.ts",
];

const files = ["main/services", "shared"]
  .flatMap((dir) =>
    readdirSync(join(SRC, dir), { recursive: true, encoding: "utf8" }).map(
      (name) => join(SRC, dir, name),
    ),
  )
  .filter(
    (path) =>
      path.endsWith(".ts") &&
      !path.endsWith(".test.ts") &&
      !ELSEWHERE.some((part) =>
        relative(SRC, path).replaceAll("\\", "/").startsWith(part),
      ),
  );

const sources = files.map((path) => ({
  name: relative(SRC, path).replaceAll("\\", "/"),
  ast: ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  ),
}));

/** Top-level string constants, by name. */
const constants = new Map<string, ts.Expression>();
for (const { ast } of sources)
  for (const statement of ast.statements)
    if (ts.isVariableStatement(statement))
      for (const d of statement.declarationList.declarations)
        if (
          ts.isIdentifier(d.name) &&
          /^[A-Z][A-Z_]+$/.test(d.name.text) &&
          d.initializer
        )
          constants.set(d.name.text, d.initializer);

const SAMPLE = "7";

/**
 * What stands in a place of a template that the source does not spell out:
 * a text with a rule where the services put another provenance text.
 */
function sample(node: ts.Expression): string {
  const code = node.getText();
  if (/\.(reason|method)$/.test(code)) return "parcel union failed";
  if (code.includes("confirmedAt")) return "2026-01-02";
  // Where the site model starts, and beside a road (`plotBesideRoad`).
  if (code === "start") return "parcel at the point";
  return SAMPLE;
}

/** Every text an expression can produce; null when it is not a text. */
function texts(node: ts.Expression): string[] | null {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isParenthesizedExpression(node)) return texts(node.expression);
  if (ts.isConditionalExpression(node)) {
    const both = [texts(node.whenTrue), texts(node.whenFalse)];
    return both.some(Boolean) ? both.flatMap((t) => t ?? []) : null;
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    const [a, b] = [texts(node.left), texts(node.right)];
    if (!a && !b) return null;
    return (a ?? [SAMPLE]).flatMap((x) => (b ?? [SAMPLE]).map((y) => x + y));
  }
  if (ts.isTemplateExpression(node)) {
    let out = [node.head.text];
    for (const span of node.templateSpans) {
      const values = texts(span.expression) ?? [sample(span.expression)];
      out = out.flatMap((x) => values.map((v) => x + v + span.literal.text));
    }
    return out;
  }
  if (ts.isIdentifier(node)) {
    const constant = constants.get(node.text);
    return constant ? texts(constant) : null;
  }
  return null;
}

const found = new Map<string, string>();

function collect(node: ts.Node, where: string): void {
  if (ts.isExpression(node)) {
    const values = texts(node);
    if (values) {
      for (const value of values) if (value.trim()) found.set(value, where);
      return;
    }
  }
  if (ts.isArrayLiteralExpression(node)) {
    for (const element of node.elements)
      collect(
        ts.isSpreadElement(element) ? element.expression : element,
        where,
      );
  } else if (ts.isConditionalExpression(node)) {
    collect(node.whenTrue, where);
    collect(node.whenFalse, where);
  } else if (ts.isParenthesizedExpression(node)) {
    collect(node.expression, where);
  }
}

const propertyName = (node: ts.ObjectLiteralElementLike): string =>
  node.name && ts.isIdentifier(node.name) ? node.name.text : "";

for (const { name, ast } of sources) {
  const cascade = /main\/services\/boundary\/(cascade|boundary\.service)/.test(
    name,
  );
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      const names = new Set(node.properties.map(propertyName));
      const evidence =
        names.has("method") && (names.has("source") || names.has("confidence"));
      for (const property of node.properties) {
        if (!ts.isPropertyAssignment(property)) continue;
        const key = propertyName(property);
        if (
          key === "limitations" ||
          (evidence && (key === "source" || key === "method")) ||
          (cascade && key === "reason") ||
          (name.endsWith("analyze.service.ts") && key === "reason") ||
          key === "ambiguity"
        )
          collect(property.initializer, name);
      }
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText();
      if (
        /^(trace|limitations)\.push$/.test(callee) ||
        (cascade && callee === "declined")
      )
        for (const argument of node.arguments) collect(argument, name);
    }
    // The notes a stage joins into its reason.
    if (
      cascade &&
      ts.isVariableDeclaration(node) &&
      node.name.getText() === "parts" &&
      node.initializer
    )
      collect(node.initializer, name);
    if (
      ts.isFunctionDeclaration(node) &&
      /Limitations?$/.test(node.name?.text ?? "")
    ) {
      const returns = (child: ts.Node): void => {
        if (ts.isReturnStatement(child) && child.expression)
          collect(child.expression, name);
        if (
          ts.isCallExpression(child) &&
          child.expression.getText() === "out.push"
        )
          for (const argument of child.arguments) collect(argument, name);
        ts.forEachChild(child, returns);
      };
      ts.forEachChild(node, returns);
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
}

describe("provenance texts of the services", () => {
  it("are found in the source", () => {
    const names = new Set(found.values());
    for (const file of [
      "main/services/boundary/cascade.ts",
      "main/services/boundary/cascade-site.ts",
      "main/services/boundary/cascade-hull.ts",
      "main/services/boundary/boundary.service.ts",
      "main/services/imagery/detection.service.ts",
      "main/services/imagery/detection/roof-mask.ts",
      "main/services/analysis/risk/evidence.ts",
      "main/services/analysis/risk.service.ts",
      "main/services/analysis/hazard-api.service.ts",
      "main/services/hail/weather.service.ts",
      "shared/parcel-picker.ts",
      "shared/model-manifest.ts",
    ])
      expect(names, file).toContain(file);
    expect(found.size).toBeGreaterThan(80);
  });

  it("all have a rule in shared/provenance-text.ts", () => {
    const missing = [...found]
      .filter(([text]) => !hasProvenanceText(text))
      .map(([text, where]) => `${where}: ${text}`);
    expect(missing).toEqual([]);
  });

  it("leave no internal name in a German or French line", () => {
    const internal =
      /stage \d|selection:|only-option|ONNX|MANUAL|Postcode|sliding-window|cascade|\{\d|undefined/;
    for (const locale of ["de", "fr"] as const)
      for (const text of found.keys())
        expect(provenanceText(text, locale)).not.toMatch(internal);
  });
});

describe("provenance texts built from lists", () => {
  it("name every boundary source, stored in capitals", () => {
    for (const source of BoundarySourceSchema.options)
      expect(hasProvenanceText(source.toUpperCase()), source).toBe(true);
    // The area estimate's model name stands as the source of its evidence.
    expect(hasProvenanceText("stub-area-heuristic")).toBe(true);
  });

  it("cover every reason for an image choice and every gap", () => {
    const candidate = {
      label: "DOP20 Bayern",
      capturedAt: "2026-05-23",
      resolutionM: 0.2,
      zoom: 19,
    };
    for (const reason of ImagerySelectionReasonSchema.options)
      for (const gap of [undefined, ...OwnSourceGapSchema.options]) {
        const line = describeImagerySelection({
          mode: "auto",
          chosen: candidate,
          reason,
          candidates: [],
          ...(gap ? { fallbackFrom: { label: "Eigene Quelle", gap } } : {}),
        } as unknown as ImagerySelection);
        const de = provenanceText(line, "de");
        expect(de).toContain("Fahrzeuge gezählt auf DOP20 Bayern");
        expect(de).toContain("23.05.2026");
        expect(de).not.toContain(reason);
        expect(de).not.toMatch(/own source|not reachable|HTTP error|image/);
      }
  });

  it("cover every gap of a source tried first, on both endpoints", () => {
    for (const gap of ImageryGapSchema.options)
      for (const endpoint of [undefined, "alternate"] as const) {
        const line = describeImagerySelection({
          mode: "auto",
          chosen: {
            label: "Esri World Imagery",
            capturedAt: "2025-06-18",
            resolutionM: 0.5,
            zoom: 19,
          },
          reason: "no-sharp-source",
          candidates: [],
          unavailable: [{ id: "dop:BW", label: "DOP20 BW", endpoint, gap }],
        } as unknown as ImagerySelection);
        const de = provenanceText(line, "de");
        expect(de).toContain("zuerst versucht: DOP20 BW");
        expect(de).not.toMatch(
          /tried first|endpoint|reachable|HTTP|image|undefined/,
        );
      }
  });

  it("name every parcel feature, role, cadastre and provider", () => {
    for (const feature of SITE_FEATURES.filter((f) => f !== "bias"))
      expect(
        provenanceText(
          `in doubt: 1200 m² joined at 45% (${feature} +1.2)`,
          "de",
        ),
      ).not.toMatch(new RegExp(`${feature} `));
    for (const role of ["parcel", "building", "parkingSurface"])
      expect(
        provenanceText(
          `Boundary represents ${role}, not a confirmed operational lot`,
          "de",
        ),
      ).not.toContain(` ${role},`);
    for (const state of ["Bayern", "Sachsen", "Nordrhein-Westfalen", "?"])
      expect(hasProvenanceText(cadastreSourceLine(state)), state).toBe(true);
    for (const id of NAT_CAT_API_PROVIDERS) {
      expect(provenanceText(id, "de")).toBe(sourceLabel(id));
      expect(hasProvenanceText(sourceLabel(id))).toBe(true);
    }
  });
});
