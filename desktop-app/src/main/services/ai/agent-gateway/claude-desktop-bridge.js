"use strict";

/**
 * Bridge between Claude Desktop and the agent gateway of Dealership Risk
 * Mapping. Claude Desktop talks to a local program over stdin and stdout
 * (one JSON-RPC message per line); the app listens on 127.0.0.1. This file
 * passes the messages on and nothing else: it has no dependencies, talks to
 * this computer only and writes nothing to disk.
 *
 * It is packed into the .mcpb file as it is (claude-desktop-package.ts).
 */

const http = require("node:http");
const readline = require("node:readline");

const PORT = Number(process.env.DRM_PORT);
const TOKEN = (process.env.DRM_TOKEN || "").trim();
/** How often a closed app is looked for after Claude Desktop started. */
const RETRY_MS = 3000;
/** The app answers from stored data; a control command waits for the window. */
const TIMEOUT_MS = 120000;

const NOT_RUNNING =
  "Dealership Risk Mapping cannot be reached. Ask the user to open the app and to check that access for other AI tools is switched on in its AI settings and that the port matches.";
const WRONG_TOKEN =
  "Dealership Risk Mapping did not accept the token. Ask the user to copy the current token from the app's AI settings into the settings of this extension in Claude.";

function send(message) {
  process.stdout.write(JSON.stringify(message) + "\n");
}

/** One POST to the app: `{ status, body }`, or a rejection when it is closed. */
function post(message) {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify(message), "utf8");
    const version =
      message.params &&
      message.params._meta &&
      message.params._meta["io.modelcontextprotocol/protocolVersion"];
    const request = http.request(
      {
        host: "127.0.0.1",
        port: PORT,
        path: "/mcp",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "Content-Length": body.length,
          Authorization: "Bearer " + TOKEN,
          "User-Agent": "claude-desktop-bridge",
          ...(typeof version === "string"
            ? { "MCP-Protocol-Version": version }
            : {}),
        },
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () =>
          resolve({
            status: response.statusCode,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    request.setTimeout(TIMEOUT_MS, () =>
      request.destroy(new Error("timed out")),
    );
    request.on("error", reject);
    request.end(body);
  });
}

let retry = null;

/** Claude started before the app: tell it to read the tools once it is there. */
function waitForApp() {
  if (retry) return;
  retry = setInterval(() => {
    post({ jsonrpc: "2.0", id: "bridge-ping", method: "ping" }).then(
      ({ status }) => {
        if (status !== 200 || !retry) return;
        clearInterval(retry);
        retry = null;
        send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
      },
      () => {},
    );
  }, RETRY_MS);
}

/** The answer in place of the app's while it cannot give one. */
function answerWithoutApp(message, reason) {
  const reply = (result) => send({ jsonrpc: "2.0", id: message.id, result });
  const params = message.params || {};
  switch (message.method) {
    case "initialize":
      waitForApp();
      return reply({
        protocolVersion: params.protocolVersion || "2025-11-25",
        capabilities: { tools: { listChanged: true } },
        serverInfo: {
          name: "dealership-risk-mapping",
          title: "Dealership Risk Mapping",
          version: "0.0.0",
        },
        instructions: reason,
      });
    case "tools/list":
      waitForApp();
      return reply({ tools: [] });
    case "tools/call":
      // As a tool result, so the model can tell the user what to do.
      return reply({
        content: [{ type: "text", text: reason }],
        isError: true,
      });
    default:
      return send({
        jsonrpc: "2.0",
        id: message.id,
        error: { code: -32603, message: reason },
      });
  }
}

async function forward(message) {
  const expectsAnswer = message.id !== undefined && message.id !== null;
  let answer;
  try {
    answer = await post(message);
  } catch {
    if (expectsAnswer) answerWithoutApp(message, NOT_RUNNING);
    return;
  }
  if (!expectsAnswer) return;
  if (answer.status === 401) return answerWithoutApp(message, WRONG_TOKEN);
  try {
    const parsed = JSON.parse(answer.body);
    if (parsed && parsed.jsonrpc === "2.0") return send(parsed);
  } catch {
    // Not from the app: another program listens on the port.
  }
  answerWithoutApp(message, NOT_RUNNING);
}

const lines = readline.createInterface({ input: process.stdin });
lines.on("line", (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return send({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
  }
  if (message && typeof message === "object") void forward(message);
});
// Claude closed the connection: running answers may finish, then the
// process ends.
lines.on("close", () => {
  if (retry) clearInterval(retry);
  retry = null;
});
