import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AddressRepairAnswerSchema } from "@shared/address-repair";
import { ChatToolPlanAnswerSchema } from "@shared/chat-tools";
import { EvidenceMemoAnswerSchema } from "@shared/evidence-memo";
import { ColumnMappingAnswerSchema } from "@shared/import-fields";
import { PortfolioQueryAnswerSchema } from "@shared/portfolio-query";
import { QuestionnaireAnswersAnswerSchema } from "@shared/questionnaire-answers";
import { ReviewPlanAnswerSchema } from "@shared/review-plan";
import { ScenarioDraftAnswerSchema } from "@shared/scenario-draft";
import {
  BoundaryOpinionAnswerSchema,
  SiteCheckAnswerSchema,
} from "@shared/site-check";
import {
  answerJsonSchema,
  withoutNulls,
  type JsonSchema,
} from "./answer-schema";

const ANSWERS = {
  AddressRepairAnswerSchema,
  BoundaryOpinionAnswerSchema,
  ChatToolPlanAnswerSchema,
  ColumnMappingAnswerSchema,
  EvidenceMemoAnswerSchema,
  PortfolioQueryAnswerSchema,
  QuestionnaireAnswersAnswerSchema,
  ReviewPlanAnswerSchema,
  ScenarioDraftAnswerSchema,
  SiteCheckAnswerSchema,
};

const ALLOWED = new Set([
  "type",
  "description",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "enum",
  "anyOf",
]);

/** Every schema node with the rules all providers share. */
function check(node: JsonSchema): void {
  for (const key of Object.keys(node)) expect(ALLOWED).toContain(key);
  if (node.anyOf) {
    expect(node.type).toBeUndefined();
    for (const choice of node.anyOf as JsonSchema[]) check(choice);
  }
  if (node.type === "array") check(node.items as JsonSchema);
  if (node.type === "object") {
    const properties = node.properties as Record<string, JsonSchema>;
    expect(node.additionalProperties).toBe(false);
    expect(node.required).toEqual(Object.keys(properties));
    for (const property of Object.values(properties)) check(property);
  }
}

describe("answer schemas for structured outputs", () => {
  it.each(Object.entries(ANSWERS))(
    "%s has a strict form every provider accepts",
    (_name, schema) => {
      const converted = answerJsonSchema(schema);
      expect(converted?.type).toBe("object");
      check(converted!);
    },
  );

  it("makes an optional property required and nullable, a default one required", () => {
    const converted = answerJsonSchema(
      z.object({
        id: z.string().max(5),
        note: z.string().optional(),
        width: z.number().nullable().optional(),
        flag: z.boolean().default(true),
      }),
    );
    expect(converted).toEqual({
      type: "object",
      properties: {
        id: { type: "string" },
        note: { anyOf: [{ type: "string" }, { type: "null" }] },
        width: { anyOf: [{ type: "number" }, { type: "null" }] },
        flag: { type: "boolean" },
      },
      required: ["id", "note", "width", "flag"],
      additionalProperties: false,
    });
  });

  it("gives up on schemas with free keys or without a type", () => {
    expect(answerJsonSchema(z.record(z.string(), z.string()))).toBeNull();
    expect(
      answerJsonSchema(z.object({ args: z.record(z.string(), z.unknown()) })),
    ).toBeNull();
    expect(answerJsonSchema(z.object({ any: z.unknown() }))).toBeNull();
    expect(answerJsonSchema(z.array(z.string()))).toBeNull();
  });

  it("drops null properties at every level, not array entries", () => {
    expect(
      withoutNulls({ a: null, b: { c: null, d: 1 }, e: [{ f: null }, null] }),
    ).toEqual({ b: { d: 1 }, e: [{}, null] });
  });
});
