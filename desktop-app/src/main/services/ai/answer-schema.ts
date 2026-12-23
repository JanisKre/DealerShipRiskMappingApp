import { z } from "zod";

/**
 * JSON schemas for the providers' structured outputs, derived from the Zod
 * schema an answer is checked against anyway. A schema only makes an
 * unusable answer rarer; the Zod check stays the one that counts, because
 * lengths and limits are not enforced by every provider and some servers
 * ignore the field.
 */

export type JsonSchema = { [key: string]: unknown };

const isObject = (value: unknown): value is JsonSchema =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Thrown inside the conversion: this schema has no strict form. */
class NotStrict extends Error {}

/**
 * The subset OpenAI (strict), Claude, Gemini and Ollama all accept: every
 * property listed and required, `additionalProperties: false`, `anyOf`
 * instead of `oneOf`, no numeric, length or array limits. An optional
 * property is required and may be null; see {@link withoutNulls}.
 */
function strict(node: unknown): JsonSchema {
  if (!isObject(node)) throw new NotStrict();
  const description =
    typeof node.description === "string"
      ? { description: node.description }
      : {};
  const choices = node.anyOf ?? node.oneOf;
  if (Array.isArray(choices))
    return { ...description, anyOf: choices.map(strict) };
  if (Array.isArray(node.type)) {
    // ["number", "null"], as Zod writes a nullable primitive.
    const values = Array.isArray(node.enum) ? node.enum : null;
    return {
      ...description,
      anyOf: node.type.map((type: unknown) =>
        type === "null"
          ? { type }
          : strict({
              ...node,
              description: undefined,
              type,
              ...(values ? { enum: values.filter((v) => v !== null) } : {}),
            }),
      ),
    };
  }
  if (node.const !== undefined)
    return { ...description, type: typeof node.const, enum: [node.const] };
  if (Array.isArray(node.enum))
    return { ...description, type: node.type ?? "string", enum: node.enum };
  switch (node.type) {
    case "string":
    case "number":
    case "integer":
    case "boolean":
    case "null":
      return { ...description, type: node.type };
    case "array":
      return { ...description, type: "array", items: strict(node.items) };
    case "object": {
      // A record has no listed keys: a strict schema would only allow `{}`.
      if (!isObject(node.properties) || isObject(node.additionalProperties))
        throw new NotStrict();
      const required = new Set(
        Array.isArray(node.required) ? node.required : [],
      );
      const properties = Object.fromEntries(
        Object.entries(node.properties).map(([key, value]) => {
          const inner = strict(value);
          const hasDefault = isObject(value) && value.default !== undefined;
          return [
            key,
            required.has(key) || hasDefault ? inner : nullable(inner),
          ];
        }),
      );
      return {
        ...description,
        type: "object",
        properties,
        required: Object.keys(properties),
        additionalProperties: false,
      };
    }
    default:
      // $ref (recursive), allOf, or no type at all.
      throw new NotStrict();
  }
}

function nullable(schema: JsonSchema): JsonSchema {
  const choices = Array.isArray(schema.anyOf) ? schema.anyOf : [schema];
  return choices.some((c) => isObject(c) && c.type === "null")
    ? schema
    : { anyOf: [...choices, { type: "null" }] };
}

/** The strict JSON schema of `schema`, or null when it has none. */
export function answerJsonSchema(schema: z.ZodType): JsonSchema | null {
  try {
    const converted = strict(z.toJSONSchema(schema, { io: "input" }));
    return converted.type === "object" ? converted : null;
  } catch {
    return null;
  }
}

/**
 * The value without its null properties. A strict schema makes the model
 * write null for a property it leaves out, which an optional Zod field
 * refuses.
 */
export function withoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNulls);
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => v !== null)
      .map(([k, v]) => [k, withoutNulls(v)]),
  );
}
