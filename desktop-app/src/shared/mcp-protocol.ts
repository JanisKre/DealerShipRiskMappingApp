/**
 * Constants of MCP revision 2026-07-28 that the app's own server
 * (agent-gateway/mcp-server.ts) and its client (mcp-client.service.ts)
 * share. That revision has no handshake: version, client and capabilities
 * travel in `params._meta` of every request.
 */

/** Revisions without a handshake; the version travels with every request. */
export const MCP_MODERN_VERSIONS = ["2026-07-28"] as const;

export const META_PROTOCOL_VERSION = "io.modelcontextprotocol/protocolVersion";
export const META_CLIENT_CAPABILITIES =
  "io.modelcontextprotocol/clientCapabilities";
export const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";
export const META_CLIENT_INFO = "io.modelcontextprotocol/clientInfo";

/** JSON-RPC error codes of revision 2026-07-28. */
export const MCP_HEADER_MISMATCH = -32020;
export const MCP_MISSING_CLIENT_CAPABILITY = -32021;
export const MCP_UNSUPPORTED_VERSION = -32022;
