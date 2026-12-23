import { MCP_HOST_SERVER_NAME } from "@shared/agent-gateway";
import { writeZip } from "../../io/zip";
import bridge from "./claude-desktop-bridge.js?raw";
import { MCP_TOOLS } from "./mcp-server";

/**
 * The extension file for Claude Desktop (MCP bundle, `.mcpb`: a ZIP with
 * `manifest.json` and a small bridge program). A double click opens Claude
 * Desktop, which asks for the token and keeps it in the keychain of the
 * operating system. The file itself holds no token, so it can lie in the
 * downloads folder. Claude Desktop brings the Node.js the bridge runs on.
 */

const MANIFEST_VERSION = "0.3";
const PROJECT_URL = "https://github.com/JanisKre/DealerShipRiskMappingApp";

export function claudeDesktopManifest(
  port: number,
  appVersion: string,
): Record<string, unknown> {
  return {
    manifest_version: MANIFEST_VERSION,
    name: MCP_HOST_SERVER_NAME,
    display_name: "Dealership Risk Mapping",
    version: appVersion,
    description:
      "Read your motor-dealer portfolios from the Dealership Risk Mapping app on this computer.",
    long_description:
      "Connects Claude to the Dealership Risk Mapping app on this computer. The app must be open, with access for other AI tools switched on in its AI settings. All amounts are screening estimates, not an insurance, engineering or legal decision. What Claude reads is sent to Anthropic like the rest of the conversation.",
    author: { name: "Dealership Risk Mapping", url: PROJECT_URL },
    homepage: PROJECT_URL,
    license: "AGPL-3.0-only",
    server: {
      type: "node",
      entry_point: "server/index.js",
      mcp_config: {
        command: "node",
        args: ["${__dirname}/server/index.js"],
        env: {
          DRM_PORT: "${user_config.port}",
          DRM_TOKEN: "${user_config.token}",
        },
      },
    },
    tools: MCP_TOOLS.map(({ name, title }) => ({ name, description: title })),
    // Remote control, when the user switches it on, adds more.
    tools_generated: true,
    compatibility: {
      platforms: ["darwin", "win32"],
      runtimes: { node: ">=18.0.0" },
    },
    user_config: {
      token: {
        type: "string",
        title: "Token",
        description:
          "Copy it in Dealership Risk Mapping under Settings, AI, access for other AI tools.",
        sensitive: true,
        required: true,
      },
      port: {
        type: "number",
        title: "Port",
        description: "The port shown in the same place.",
        default: port,
        min: 1024,
        max: 65535,
        required: true,
      },
    },
  };
}

export function claudeDesktopPackage(port: number, appVersion: string): Buffer {
  return writeZip([
    {
      name: "manifest.json",
      data: Buffer.from(
        `${JSON.stringify(claudeDesktopManifest(port, appVersion), null, 2)}\n`,
      ),
    },
    { name: "server/index.js", data: Buffer.from(bridge) },
  ]);
}
