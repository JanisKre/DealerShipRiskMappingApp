import { timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import {
  GATEWAY_HOST,
  checkGatewayRequest,
  isLoopbackOrigin,
  type AgentGatewaySettings,
} from "@shared/agent-gateway";
import { A2A_CARD_PATH, A2aAgent, buildAgentCard } from "./a2a";
import type { AppControl } from "./app-control";
import {
  RunAgentInputSchema,
  type RunAgentInput,
  agUiRun,
  chatMessagesFromAgUi,
  encodeAgUiEvent,
} from "./ag-ui";
import {
  resolvePortfolio,
  withPlainNames,
  type GatewayData,
} from "./gateway-data";
import { RPC_PARSE_ERROR, rpcError } from "./json-rpc";
import { answerMcpRequest } from "./mcp-server";
import { AnalysisTaskStore } from "./mcp-tasks";
import { portfolioContextText, portfolioSummary } from "./portfolio-facts";
import type { GatewayToolCall } from "./tool-log";
import type { ToolCallRecord } from "../ai-log.service";
import type { ChatMessage } from "@shared/types";

/**
 * HTTP server of the agent gateway. Binds to 127.0.0.1 only; every request
 * passes `checkGatewayRequest` (Host, Origin, bearer token) before a route
 * runs. Bodies are JSON and capped. No route writes data itself; with
 * remote control switched on, the MCP route can ask the app window to act
 * (`deps.control`).
 */

export const GATEWAY_MAX_BODY_BYTES = 1_000_000;

/**
 * AG-UI runs use the AI provider configured in the app, at the user's cost.
 * A client with the token (or a runaway agent loop) gets at most this many
 * at once and per window, then 429 with Retry-After.
 */
export const AG_UI_MAX_CONCURRENT_RUNS = 2;
export const AG_UI_MAX_RUNS_PER_WINDOW = 30;
export const AG_UI_RUN_WINDOW_MS = 10 * 60 * 1000;

/**
 * Tool calls answered per minute, over MCP and A2A together. An agent makes
 * a few per second at most, a script that reads a large portfolio location
 * by location some hundred in a row; ten per second, minute after minute, is
 * a loop. It is told to wait instead of keeping the app busy.
 */
export const GATEWAY_MAX_TOOL_CALLS = 600;
export const GATEWAY_TOOL_CALL_WINDOW_MS = 60_000;

/** Concurrency and a sliding window over run starts. */
export class RunLimiter {
  private active = 0;
  private readonly starts: number[] = [];

  constructor(
    private readonly maxConcurrent = AG_UI_MAX_CONCURRENT_RUNS,
    private readonly maxPerWindow = AG_UI_MAX_RUNS_PER_WINDOW,
    private readonly windowMs = AG_UI_RUN_WINDOW_MS,
    private readonly now: () => number = Date.now,
  ) {}

  /** A release function, or the seconds to wait before trying again. */
  acquire(): { release: () => void } | { retryAfterS: number } {
    const t = this.now();
    while (this.starts.length > 0 && t - this.starts[0] >= this.windowMs)
      this.starts.shift();
    if (this.active >= this.maxConcurrent) return { retryAfterS: 5 };
    if (this.starts.length >= this.maxPerWindow) {
      return {
        retryAfterS: Math.max(
          1,
          Math.ceil((this.starts[0] + this.windowMs - t) / 1000),
        ),
      };
    }
    this.active += 1;
    this.starts.push(t);
    let released = false;
    return {
      release: () => {
        if (released) return;
        released = true;
        this.active -= 1;
      },
    };
  }
}

export interface GatewayDeps {
  data: GatewayData;
  token: string;
  appVersion: string;
  /** Answer stream of the portfolio chat (AG-UI); throws when no AI is set up. */
  chat: (
    messages: ChatMessage[],
    context: string,
    signal: AbortSignal,
  ) => AsyncIterable<string>;
  /** Wraps a route so AI calls inside it are attributed in the record book. */
  withFeature?: <T>(feature: string, fn: () => T) => T;
  /** Remote control of the app window; used only while `settings.control` is on. */
  control?: AppControl;
  /**
   * Tasks of analyses started over MCP. Passed in so they outlive a restart
   * of the server (a changed setting); without it the server keeps its own.
   */
  tasks?: AnalysisTaskStore;
  /** Files every MCP tool call and A2A skill in the AI record book. */
  recordToolCall?: (call: ToolCallRecord) => void;
}

/** A header that was sent once; a repeated one is ambiguous and ignored. */
function single(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function tokensEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function readBody(req: IncomingMessage): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > GATEWAY_MAX_BODY_BYTES) {
        // Too large: answer 413 now and let the rest of the body run off
        // unread, so the client receives the answer instead of a reset
        // connection. A body that never ends is cut.
        resolve(null);
        chunks.length = 0;
        if (size > GATEWAY_MAX_BODY_BYTES * 8) req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", () => resolve(null));
  });
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  res.end(JSON.stringify(body));
}

export class AgentGatewayServer {
  private server: Server | null = null;
  private port = 0;
  private requestCount = 0;
  private readonly a2a: A2aAgent;
  private readonly tasks: AnalysisTaskStore;
  private readonly agUiRuns = new RunLimiter();
  private readonly toolCalls = new RunLimiter(
    Infinity,
    GATEWAY_MAX_TOOL_CALLS,
    GATEWAY_TOOL_CALL_WINDOW_MS,
  );
  private readonly data: GatewayData;
  /** Refusals are filed once per window, not once per refused call. */
  private limitFiledAt = -Infinity;

  constructor(
    private readonly settings: AgentGatewaySettings,
    private readonly deps: GatewayDeps,
  ) {
    this.data = withPlainNames(deps.data);
    this.a2a = new A2aAgent(
      this.data,
      (call) => this.fileToolCall(call),
      () => this.toolCallWait("gateway:a2a"),
    );
    this.tasks = deps.tasks ?? new AnalysisTaskStore();
  }

  /** Adds where the call came in and passes it to the record book. */
  private fileToolCall(call: GatewayToolCall): void {
    this.deps.recordToolCall?.({
      ...call,
      endpoint: `${GATEWAY_HOST}:${this.port}`,
    });
  }

  /** Counts a tool call; the seconds to wait when there were too many. */
  private toolCallWait(route: GatewayToolCall["route"]): number | null {
    const slot = this.toolCalls.acquire();
    if ("release" in slot) {
      slot.release();
      return null;
    }
    const now = Date.now();
    if (now - this.limitFiledAt >= GATEWAY_TOOL_CALL_WINDOW_MS) {
      this.limitFiledAt = now;
      this.fileToolCall({
        route,
        tool: "rate-limit",
        argsSummary: "{}",
        resultChars: 0,
        startedAt: now,
        error: `Further calls refused: more than ${GATEWAY_MAX_TOOL_CALLS} per minute`,
      });
    }
    return slot.retryAfterS;
  }

  get boundPort(): number {
    return this.port;
  }

  get requests(): number {
    return this.requestCount;
  }

  /** Resolves with the bound port (`port: 0` in tests picks a free one). */
  start(port: number = this.settings.port): Promise<number> {
    return new Promise((resolve, reject) => {
      const server = createServer((req, res) => {
        void this.route(req, res).catch(() => {
          if (!res.headersSent) sendJson(res, 500, { error: "internal" });
          else res.end();
        });
      });
      server.once("error", reject);
      server.listen(port, GATEWAY_HOST, () => {
        this.server = server;
        this.port = (server.address() as AddressInfo).port;
        resolve(this.port);
      });
    });
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      const server = this.server;
      this.server = null;
      if (!server) return resolve();
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }

  private async route(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    this.requestCount += 1;
    const path = (req.url ?? "/").split("?")[0];
    const origin = req.headers.origin;
    const isCard = path === A2A_CARD_PATH && this.settings.a2a;
    const cors: Record<string, string> =
      origin && isLoopbackOrigin(origin)
        ? {
            "Access-Control-Allow-Origin": origin,
            Vary: "Origin",
            "Access-Control-Allow-Headers":
              "Authorization, Content-Type, Accept, A2A-Version, Mcp-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id",
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          }
        : {};
    const preflight = req.method === "OPTIONS";
    const rejection = checkGatewayRequest({
      host: req.headers.host,
      origin,
      authorization: req.headers.authorization,
      port: this.port,
      token: this.deps.token,
      // Preflights carry no credentials; the card is public by design.
      requireToken: !preflight && !isCard,
      tokensEqual,
    });
    if (rejection) {
      return sendJson(
        res,
        rejection.status,
        { error: rejection.reason },
        rejection.status === 401 ? { "WWW-Authenticate": "Bearer" } : {},
      );
    }
    if (preflight) {
      res.writeHead(204, cors);
      return void res.end();
    }

    if (isCard && req.method === "GET") {
      return sendJson(
        res,
        200,
        buildAgentCard(this.port, this.deps.appVersion),
        cors,
      );
    }
    const enabled =
      (path === "/mcp" && this.settings.mcp) ||
      (path === "/a2a" && this.settings.a2a) ||
      (path === "/ag-ui" && this.settings.agUi);
    if (!enabled) return sendJson(res, 404, { error: "not found" }, cors);
    if (req.method !== "POST") {
      // MCP: no server-initiated stream (GET) and no sessions (DELETE).
      return sendJson(
        res,
        405,
        { error: "method not allowed" },
        {
          ...cors,
          Allow: "POST, OPTIONS",
        },
      );
    }
    const body = await readBody(req);
    if (!body) return sendJson(res, 413, { error: "body too large" }, cors);
    let json: unknown;
    try {
      json = JSON.parse(body.toString("utf8"));
    } catch {
      return path === "/ag-ui"
        ? sendJson(res, 400, { error: "invalid JSON" }, cors)
        : sendJson(
            res,
            400,
            rpcError(null, RPC_PARSE_ERROR, "Parse error"),
            cors,
          );
    }

    if (path === "/mcp") {
      const answer = await answerMcpRequest(
        json,
        this.data,
        this.deps.appVersion,
        {
          control: this.settings.control ? (this.deps.control ?? null) : null,
          tasks: this.tasks,
          headers: {
            protocolVersion: single(req.headers["mcp-protocol-version"]),
            method: single(req.headers["mcp-method"]),
            name: single(req.headers["mcp-name"]),
            userAgent: single(req.headers["user-agent"]),
          },
          onToolCall: (call) => this.fileToolCall(call),
          toolCallWait: () => this.toolCallWait("gateway:mcp"),
        },
      );
      if (!answer.body) {
        res.writeHead(answer.status, cors);
        return void res.end();
      }
      return sendJson(res, answer.status, answer.body, cors);
    }
    if (path === "/a2a") {
      const header = req.headers["a2a-version"];
      return sendJson(
        res,
        200,
        this.a2a.handle(json, Array.isArray(header) ? header[0] : header),
        cors,
      );
    }
    return this.runAgUi(json, res, cors);
  }

  private async runAgUi(
    json: unknown,
    res: ServerResponse,
    cors: Record<string, string>,
  ): Promise<void> {
    const parsed = RunAgentInputSchema.safeParse(json);
    if (!parsed.success) {
      return sendJson(res, 400, { error: "invalid RunAgentInput" }, cors);
    }
    const slot = this.agUiRuns.acquire();
    if ("retryAfterS" in slot) {
      return sendJson(
        res,
        429,
        { error: "too many AI runs" },
        { ...cors, "Retry-After": String(slot.retryAfterS) },
      );
    }
    try {
      await this.streamAgUi(parsed.data, res, cors);
    } finally {
      slot.release();
    }
  }

  private async streamAgUi(
    input: RunAgentInput,
    res: ServerResponse,
    cors: Record<string, string>,
  ): Promise<void> {
    const session = resolvePortfolio(
      this.data,
      input.forwardedProps?.portfolioId,
    );
    const controller = new AbortController();
    res.on("close", () => controller.abort());
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "X-Content-Type-Options": "nosniff",
      ...cors,
    });
    const messages = chatMessagesFromAgUi(input);
    const run = (): AsyncIterable<string> =>
      messages.length === 0
        ? NO_TOKENS
        : this.deps.chat(
            messages,
            session
              ? portfolioContextText(session)
              : "No portfolio has been saved yet.",
            controller.signal,
          );
    const snapshot = session
      ? { portfolio: portfolioSummary(session) }
      : undefined;
    const write = async (): Promise<void> => {
      for await (const event of agUiRun(input, lazy(run), snapshot)) {
        if (controller.signal.aborted) break;
        res.write(encodeAgUiEvent(event));
      }
    };
    await (this.deps.withFeature
      ? this.deps.withFeature("gateway:ag-ui", write)
      : write());
    res.end();
  }
}

/** The answer to a run without a user message: nothing. */
const NO_TOKENS: AsyncIterable<string> = {
  [Symbol.asyncIterator]: () => ({
    next: async () => ({ done: true as const, value: undefined }),
  }),
};

/** Defers creating the stream until it is read, so a set-up error becomes RUN_ERROR. */
function lazy(make: () => AsyncIterable<string>): AsyncIterable<string> {
  return {
    [Symbol.asyncIterator]: () => {
      let iterator: AsyncIterator<string> | null = null;
      return {
        next: () => {
          iterator ??= make()[Symbol.asyncIterator]();
          return iterator.next();
        },
        return: async () => {
          await iterator?.return?.();
          return { done: true as const, value: undefined };
        },
      };
    },
  };
}
