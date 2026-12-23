/**
 * HTTP headers that mirror the body of an MCP request (revision 2026-07-28,
 * Streamable HTTP): `Mcp-Name`, and `Mcp-Param-…` for tool parameters whose
 * schema carries `x-mcp-header`.
 */

/** Plain ASCII without outer whitespace; anything else travels as Base64. */
const SAFE_VALUE = /^(?:[\x21-\x7e](?:[\x20-\x7e\t]*[\x21-\x7e])?)?$/;
const BASE64_SENTINEL = /^=\?base64\?.*\?=$/;

export function encodeHeaderValue(value: string): string {
  if (SAFE_VALUE.test(value) && !BASE64_SENTINEL.test(value)) return value;
  return `=?base64?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

interface HeaderParam {
  /** Property names from the root of the arguments to the value. */
  path: string[];
  header: string;
}

const ANNOTATION = "x-mcp-header";
const HEADER_TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]{1,100}$/;
const PRIMITIVE_TYPES = new Set(["string", "integer", "boolean"]);
/** Keywords whose value is data, not a schema. */
const DATA_KEYWORDS = new Set(["default", "const", "enum", "examples"]);
const MAX_SCHEMA_DEPTH = 32;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The annotated parameters of a tool's input schema, or null when an
 * annotation breaks the rules (then the tool must not be used): a valid and
 * unique header name, on a string, integer or boolean that is reached from
 * the root through `properties` alone.
 */
export function headerParams(inputSchema: unknown): HeaderParam[] | null {
  const found: HeaderParam[] = [];
  const names = new Set<string>();

  /** `path` is null once a step other than `properties` was taken. */
  function visit(node: unknown, path: string[] | null, depth: number): boolean {
    if (depth > MAX_SCHEMA_DEPTH) return false;
    if (Array.isArray(node))
      return node.every((item) => visit(item, null, depth + 1));
    if (!isRecord(node)) return true;
    if (ANNOTATION in node) {
      const header = node[ANNOTATION];
      if (
        !path?.length ||
        typeof header !== "string" ||
        !HEADER_TOKEN.test(header) ||
        names.has(header.toLowerCase()) ||
        typeof node.type !== "string" ||
        !PRIMITIVE_TYPES.has(node.type)
      )
        return false;
      names.add(header.toLowerCase());
      found.push({ path, header });
    }
    return Object.entries(node).every(([key, value]) => {
      if (key === ANNOTATION || DATA_KEYWORDS.has(key)) return true;
      if (key === "properties" && isRecord(value)) {
        return Object.entries(value).every(([name, schema]) =>
          visit(schema, path && [...path, name], depth + 1),
        );
      }
      return visit(value, null, depth + 1);
    });
  }

  return visit(inputSchema, [], 0) ? found : null;
}

/** The `Mcp-Param-…` headers of one call; absent and null values have none. */
export function paramHeaders(
  inputSchema: unknown,
  args: Record<string, unknown>,
): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const { path, header } of headerParams(inputSchema) ?? []) {
    let value: unknown = args;
    for (const step of path) {
      value =
        isRecord(value) && Object.hasOwn(value, step) ? value[step] : undefined;
    }
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    )
      headers[`Mcp-Param-${header}`] = encodeHeaderValue(String(value));
  }
  return headers;
}
