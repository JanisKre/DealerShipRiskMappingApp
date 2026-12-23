import { describe, expect, it } from "vitest";
import { encodeHeaderValue, headerParams, paramHeaders } from "./mcp-headers";

describe("MCP header values", () => {
  // The examples of the 2026-07-28 specification.
  it.each([
    ["us-west1", "us-west1"],
    ["Hello, 世界", "=?base64?SGVsbG8sIOS4lueVjA==?="],
    [" padded ", "=?base64?IHBhZGRlZCA=?="],
    ["line1\nline2", "=?base64?bGluZTEKbGluZTI=?="],
    ["=?base64?literal?=", "=?base64?PT9iYXNlNjQ/bGl0ZXJhbD89?="],
  ])("encodes %j", (value, header) => {
    expect(encodeHeaderValue(value)).toBe(header);
  });
});

describe("x-mcp-header parameters", () => {
  const schema = {
    type: "object",
    properties: {
      region: { type: "string", "x-mcp-header": "Region" },
      options: {
        type: "object",
        properties: { dry: { type: "boolean", "x-mcp-header": "Dry-Run" } },
      },
      query: { type: "string" },
    },
  };

  it("mirrors the values that are present", () => {
    expect(
      paramHeaders(schema, {
        region: "Köln",
        options: { dry: true },
        query: "x",
      }),
    ).toEqual({
      "Mcp-Param-Region": "=?base64?S8O2bG4=?=",
      "Mcp-Param-Dry-Run": "true",
    });
    expect(paramHeaders(schema, { region: null })).toEqual({});
    expect(paramHeaders(undefined, { region: "a" })).toEqual({});
  });

  it.each([
    ["an empty name", { a: { type: "string", "x-mcp-header": "" } }],
    ["a line break", { a: { type: "string", "x-mcp-header": "A\r\nB" } }],
    ["a number", { a: { type: "number", "x-mcp-header": "A" } }],
    [
      "a repeated name",
      {
        a: { type: "string", "x-mcp-header": "A" },
        b: { type: "string", "x-mcp-header": "a" },
      },
    ],
    [
      "a list item",
      { a: { type: "array", items: { type: "string", "x-mcp-header": "A" } } },
    ],
    ["a choice", { a: { anyOf: [{ type: "string", "x-mcp-header": "A" }] } }],
  ])("refuses %s", (_name, properties) => {
    expect(headerParams({ type: "object", properties })).toBeNull();
  });

  it("does not take a property or a default of that name for an annotation", () => {
    expect(
      headerParams({
        type: "object",
        properties: { "x-mcp-header": { type: "string" } },
        default: { "x-mcp-header": 1 },
      }),
    ).toEqual([]);
  });
});
