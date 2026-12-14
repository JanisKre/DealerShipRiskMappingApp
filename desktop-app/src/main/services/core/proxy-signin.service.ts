import type { ClientRequest, ClientRequestConstructorOptions } from "electron";
import {
  ProxyAuthError,
  type HttpTransport,
  type HttpTransportHooks,
} from "./http.service";
import type {
  ProxyAuthCallback,
  ProxyAuthPrompter,
} from "./proxy-auth.service";

/**
 * Proxy sign-in for the main process (docs/admin-guide.md, "Network, proxy
 * and TLS inspection").
 *
 * Electron's `net.fetch` in the main process never raises `login` for a
 * proxy that answers 407 with Basic or Digest: the request just ends with
 * the 407 (checked with Electron 45). A `net.request` with a `login`
 * listener does get the challenge. So the app keeps `net.fetch` for its
 * requests (streaming, redirect modes, abort signals and every behaviour
 * `fetchWithResilience` relies on stay as they are) and, when a response
 * is a proxy's 407, signs in once with a `net.request` handshake whose
 * `login` goes to the credential prompter. Chromium keeps accepted proxy
 * credentials in the default session's auth cache, so the request sent
 * again right after, every later `net.fetch` and the window's map tiles
 * (cross-origin images, which never get a prompt of their own) pass
 * through. A refused, cancelled or unanswered sign-in ends the request
 * with a `ProxyAuthError`, which is not retried.
 *
 * Utility processes have their own network context and do not share that
 * cache: they are forked with `respondToAuthRequestsFromMainProcess`, so
 * their challenges reach `app.on("login")` (index.ts) instead.
 */

/** The parts of Electron's `AuthInfo` the handshake reads. */
export interface SignInAuthInfo {
  isProxy: boolean;
  scheme: string;
  host: string;
  port: number;
  realm: string;
}

/** What a handshake request reports (an adapter over `net.request`). */
export interface SignInHandlers {
  login: (authInfo: SignInAuthInfo, callback: ProxyAuthCallback) => void;
  /** Response headers arrived (also a 407 after a refused challenge). */
  response: (statusCode: number) => void;
  /** The server redirected: the proxy let the request through. */
  redirect: () => void;
  error: (error: Error) => void;
}

/** Starts one handshake request to `url`; returns how to abort it. */
export type OpenSignInRequest = (
  url: string,
  handlers: SignInHandlers,
) => { abort: () => void };

export type SignInOutcome = "signed-in" | "refused" | "failed";

export interface SignInDeps {
  open: OpenSignInRequest;
  /** The app's prompter; null refuses every challenge. */
  prompter: () => Pick<ProxyAuthPrompter, "handle"> | null;
}

/** A response that is a proxy asking for credentials. */
export function isProxyChallenge(response: Response): boolean {
  return response.status === 407 && response.headers.has("proxy-authenticate");
}

/** `url`'s origin with an empty path: the handshake asks for nothing else. */
function handshakeUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:")
      return null;
    return `${parsed.origin}/`;
  } catch {
    return null;
  }
}

/**
 * Signs in to the proxy that serves `url`: a HEAD request to the URL's
 * origin whose proxy challenges go to the prompter. The first `login` of
 * the request is a first attempt; a later one means the proxy turned the
 * last answer down. While the user is asked, the caller's header time-out
 * is held (`hooks`); an abort of `signal` ends the handshake and withdraws
 * its challenge, so no prompt stays open for a request that is gone.
 */
export function signInToProxy(
  url: string,
  deps: SignInDeps,
  signal?: AbortSignal | null,
  hooks?: HttpTransportHooks,
): Promise<SignInOutcome> {
  return new Promise<SignInOutcome>((resolve, reject) => {
    const target = handshakeUrl(url);
    if (!target) {
      resolve("failed");
      return;
    }
    if (signal?.aborted) {
      reject(signal.reason as Error);
      return;
    }
    let attempts = 0;
    let withdraw: () => void = () => undefined;
    let releaseHold: (() => void) | null = null;
    let settled = false;
    const endHold = (): void => {
      releaseHold?.();
      releaseHold = null;
    };
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      withdraw();
      endHold();
      fn();
    };
    const request = deps.open(target, {
      login: (authInfo, callback) => {
        // A server (not proxy) challenge is not what this request is for.
        if (!authInfo.isProxy || settled) {
          callback();
          return;
        }
        attempts++;
        endHold();
        const prompter = deps.prompter();
        if (!prompter) {
          callback();
          return;
        }
        withdraw = prompter.handle(
          {
            host: authInfo.host,
            port: authInfo.port,
            realm: authInfo.realm,
            scheme: authInfo.scheme,
          },
          (username, password) => {
            endHold();
            callback(username, password);
          },
          {
            firstAttempt: attempts === 1,
            onWait: () => {
              endHold();
              releaseHold = hooks?.holdTimeout() ?? null;
            },
          },
        ).withdraw;
      },
      response: (statusCode) =>
        finish(() => resolve(statusCode === 407 ? "refused" : "signed-in")),
      redirect: () => finish(() => resolve("signed-in")),
      error: () => finish(() => resolve(attempts > 0 ? "refused" : "failed")),
    });
    const onAbort = (): void => {
      request.abort();
      finish(() => reject(signal?.reason as Error));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Whether a request body can be sent a second time. */
function replayable(body: RequestInit["body"]): boolean {
  return !(
    typeof ReadableStream !== "undefined" && body instanceof ReadableStream
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "the request";
  }
}

async function discard(response: Response): Promise<void> {
  // A refused CONNECT errors the body (ERR_TUNNEL_CONNECTION_FAILED).
  await response.body?.cancel().catch(() => undefined);
}

/**
 * `base` with a proxy sign-in: a response that is a proxy's 407 leads to
 * one `signIn` and one more try. Anything else passes unchanged.
 */
export function withProxySignIn(
  base: HttpTransport,
  signIn: (
    url: string,
    signal?: AbortSignal | null,
    hooks?: HttpTransportHooks,
  ) => Promise<SignInOutcome>,
): HttpTransport {
  return async (input, init, hooks) => {
    const response = await base(input, init, hooks);
    if (!isProxyChallenge(response)) return response;
    await discard(response);
    const url = input instanceof Request ? input.url : String(input);
    const host = hostOf(url);
    if (!replayable(init.body) || (input instanceof Request && input.body)) {
      throw new ProxyAuthError(host, "the request body cannot be sent twice");
    }
    const outcome = await signIn(url, init.signal, hooks);
    if (outcome !== "signed-in") {
      throw new ProxyAuthError(
        host,
        outcome === "refused"
          ? "sign-in cancelled, refused or not answered"
          : "the sign-in request failed",
      );
    }
    const retried = await base(input, init, hooks);
    if (!isProxyChallenge(retried)) return retried;
    await discard(retried);
    throw new ProxyAuthError(host, "still refused after the sign-in");
  };
}

/** `OpenSignInRequest` over Electron's `net.request` (main process). */
export function electronSignInRequest(
  request: (options: ClientRequestConstructorOptions) => ClientRequest,
): OpenSignInRequest {
  return (url, handlers) => {
    const req = request({
      url,
      method: "HEAD",
      redirect: "manual",
      // A cached answer (the origin's 301, say) would come back without
      // any proxy contact and pass for a sign-in.
      cache: "no-store",
      useSessionCookies: false,
    });
    // Every error is handled: an unhandled one (the request's or the
    // response's ERR_TUNNEL_CONNECTION_FAILED after a refused 407) would
    // show Electron's crash dialog.
    req.on("login", (authInfo, callback) => handlers.login(authInfo, callback));
    req.on("redirect", () => {
      handlers.redirect();
      req.abort();
    });
    req.on("response", (response) => {
      response.on("error", () => undefined);
      response.on("data", () => undefined);
      handlers.response(response.statusCode);
    });
    req.on("error", (error) => handlers.error(error));
    req.end();
    return { abort: () => req.abort() };
  };
}

export interface ProxySignInSchedulerDeps {
  /** Chromium's proxy for a URL ("DIRECT", "PROXY host:port; DIRECT", …). */
  resolveProxy: (url: string) => Promise<string>;
  /** Sends one request to `url` through the proxy-aware transport. */
  probe: (url: string) => Promise<void>;
  log: (message: string) => void;
  now?: () => number;
  /** Shortest gap between two sign-ins at the same proxy. */
  minIntervalMs?: number;
}

/** Shortest gap between two window-triggered sign-ins at one proxy. */
export const PROXY_SIGNIN_MIN_INTERVAL_MS = 60_000;

/** Whether a PAC-style proxy list routes through an HTTP(S) proxy. */
export function usesHttpProxy(proxyList: string): boolean {
  return proxyList
    .split(";")
    .some((entry) => /^(PROXY|HTTPS)\s/i.test(entry.trim()));
}

/**
 * Signs the main process in to the proxy of a window's image host, so the
 * window's tiles reuse the session's credentials: Chromium refuses proxy
 * authentication for cross-origin images and never asks for it. Runs at
 * start-up for the basemap hosts and again when a window request fails
 * at the proxy; one sign-in per proxy at a time, and not more often than
 * `minIntervalMs`, so failing tiles do not turn into a stream of requests.
 * Hosts reached directly (or through SOCKS) are left alone.
 */
export class ProxySignInScheduler {
  private readonly running = new Map<string, Promise<void>>();
  private readonly lastAt = new Map<string, number>();

  constructor(private readonly deps: ProxySignInSchedulerDeps) {}

  async ensure(url: string): Promise<void> {
    const target = handshakeUrl(url);
    if (!target) return;
    let proxy: string;
    try {
      proxy = await this.deps.resolveProxy(target);
    } catch {
      return;
    }
    if (!usesHttpProxy(proxy)) return;
    const running = this.running.get(proxy);
    if (running) return running;
    const now = (this.deps.now ?? Date.now)();
    const last = this.lastAt.get(proxy);
    const gap = this.deps.minIntervalMs ?? PROXY_SIGNIN_MIN_INTERVAL_MS;
    if (last !== undefined && now - last < gap) return;
    this.lastAt.set(proxy, now);
    const run = this.deps
      .probe(target)
      .catch((error: unknown) => {
        this.deps.log(
          `Proxy sign-in for window images via ${hostOf(target)}: ${error instanceof Error ? error.message : String(error)}`,
        );
      })
      .finally(() => this.running.delete(proxy));
    this.running.set(proxy, run);
    return run;
  }
}
