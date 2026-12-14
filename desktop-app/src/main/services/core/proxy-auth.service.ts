import { randomUUID } from "crypto";
import {
  PROXY_AUTH_TIMEOUT_MS,
  type ProxyAuthAnswer,
  type ProxyAuthPush,
} from "@shared/proxy-auth";

/**
 * Proxy credential prompt (shared/proxy-auth.ts, docs/admin-guide.md).
 *
 * A proxy that answers 407 with Basic or Digest reaches this prompter
 * from two places: `app.on("login")` for utility processes forked with
 * `respondToAuthRequestsFromMainProcess` (and window requests that may
 * ask), and the main process's own sign-in handshake
 * (proxy-signin.service.ts), because the main process's `net.fetch`
 * never raises `login`. Integrated authentication (NTLM, Kerberos,
 * Negotiate) never gets here. The rules:
 *
 * - The policy's `proxy.prompt: false` refuses every such challenge, as
 *   before the prompt existed, and logs why.
 * - Without an app window nobody can be asked: refused (logged once per
 *   proxy). A window that exists but is in the background still asks:
 *   the caller draws attention to it (index.ts), so a background
 *   analysis can sign in.
 * - Challenges of the same proxy that arrive while a prompt is open wait
 *   for the same answer.
 * - Every Chromium callback is answered exactly once: with the user's
 *   answer, with a refusal on "Cancel", after the time-out, when the
 *   request that asked ends (`withdraw`), or when the app quits. A prompt
 *   whose requests all ended closes.
 * - After "Cancel" or a time-out, the same proxy is refused without a new
 *   prompt for `PROXY_AUTH_QUIET_MS`, so a batch of requests does not
 *   open one prompt after the other.
 * - Whether the proxy turned the last answer down comes from Chromium
 *   (`firstAttempt: false`), not from timing.
 * - The password goes to the callback and nowhere else. "Remember for
 *   this session" keeps it in this process's memory only, until quit; a
 *   remembered answer the proxy turns down is forgotten and the user is
 *   asked again. Log lines name the proxy and the outcome, never the user
 *   name or the password.
 */

export interface ProxyChallenge {
  host: string;
  port: number;
  realm: string;
  scheme: string;
}

/** Chromium's callback: no arguments refuses the challenge. */
export type ProxyAuthCallback = (username?: string, password?: string) => void;

/** The window a prompt goes to. */
export interface ProxyPromptTarget {
  send: (push: ProxyAuthPush) => void;
  isDestroyed: () => boolean;
}

export type ProxyAuthLogLevel = "info" | "warn";

export interface ProxyAuthDeps {
  /** false when the policy switched the prompt off (`proxy.prompt`). */
  promptAllowed: () => boolean;
  /** The app window to ask in, or null when there is none. */
  promptTarget: () => ProxyPromptTarget | null;
  /** Routine outcomes at "info", refusals and failures at "warn". */
  log: (message: string, level: ProxyAuthLogLevel) => void;
  /** A prompt opened (true) or the last open one ended (false). */
  onOpenChange?: (open: boolean) => void;
  newId?: () => string;
  now?: () => number;
  timeoutMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface ProxyChallengeOptions {
  /**
   * False when Chromium asks again after an answer, i.e. the proxy turned
   * the last credentials down (`details.firstAuthAttempt` of
   * `app.on("login")`; the second and later `login` of one request).
   * Default: true.
   */
  firstAttempt?: boolean;
  /** Called when the challenge waits on a prompt (new or already open). */
  onWait?: () => void;
}

export interface ProxyChallengeTicket {
  /**
   * The request that asked has ended: its callback is refused and no
   * longer waits; a prompt nobody waits for any more closes.
   */
  withdraw: () => void;
}

/**
 * After "Cancel" or a time-out the same proxy is refused without asking
 * for this long, so the requests of a batch do not reopen the prompt one
 * after the other.
 */
export const PROXY_AUTH_QUIET_MS = 30_000;

interface PendingPrompt {
  key: string;
  label: string;
  callbacks: Set<ProxyAuthCallback>;
  target: ProxyPromptTarget;
  timer: unknown;
}

const NO_TICKET: ProxyChallengeTicket = { withdraw: () => undefined };

interface Remembered {
  username: string;
  password: string;
}

/** Wraps a callback so a second call does nothing. */
function once(callback: ProxyAuthCallback): ProxyAuthCallback {
  let done = false;
  return (username, password) => {
    if (done) return;
    done = true;
    callback(username, password);
  };
}

export class ProxyAuthPrompter {
  private readonly pending = new Map<string, PendingPrompt>();
  private readonly remembered = new Map<string, Remembered>();
  /** Where the last answer of each proxy came from (for the refusal log). */
  private readonly lastAnswer = new Map<string, "typed" | "remembered">();
  /** Until when a proxy is refused without asking (after cancel/time-out). */
  private readonly quietUntil = new Map<string, number>();
  /** Refusals already logged, so a retrying request logs once. */
  private readonly reported = new Set<string>();
  private wasOpen = false;

  constructor(private readonly deps: ProxyAuthDeps) {}

  /** Handles one challenge of a proxy. */
  handle(
    challenge: ProxyChallenge,
    rawCallback: ProxyAuthCallback,
    options: ProxyChallengeOptions = {},
  ): ProxyChallengeTicket {
    const callback = once(rawCallback);
    const key = `${challenge.scheme}|${challenge.host}:${challenge.port}|${challenge.realm}`;
    const label = `Proxy ${challenge.host}:${challenge.port} (${challenge.scheme})`;

    if (!this.deps.promptAllowed()) {
      this.logOnce(
        `policy:${key}`,
        `${label} asked for credentials; refused because the policy switches the prompt off (proxy.prompt). Ask IT for a proxy exception or integrated auth (see the admin guide).`,
      );
      callback();
      return NO_TICKET;
    }

    const refusedBefore = options.firstAttempt === false;
    if (refusedBefore) {
      // Chromium asks again after an answer: the proxy turned it down.
      const source = this.lastAnswer.get(key);
      this.lastAnswer.delete(key);
      this.remembered.delete(key);
      if (source) {
        this.deps.log(
          `${label} refused the ${source === "remembered" ? "remembered credentials" : "credentials entered in the prompt"}; asking again.`,
          "warn",
        );
      }
    } else {
      const remembered = this.remembered.get(key);
      if (remembered) {
        this.lastAnswer.set(key, "remembered");
        callback(remembered.username, remembered.password);
        return NO_TICKET;
      }
    }

    const quietUntil = this.quietUntil.get(key);
    if (quietUntil !== undefined && this.now() < quietUntil) {
      this.logOnce(
        `quiet:${key}:${quietUntil}`,
        `${label} asked for credentials again; refused without a new prompt because the last one was cancelled or not answered (for ${Math.round(PROXY_AUTH_QUIET_MS / 1000)} s).`,
        "info",
      );
      callback();
      return NO_TICKET;
    }

    for (const [id, prompt] of this.pending) {
      if (prompt.key === key) {
        prompt.callbacks.add(callback);
        options.onWait?.();
        return this.ticket(id, callback);
      }
    }

    const target = this.deps.promptTarget();
    if (!target || target.isDestroyed()) {
      this.logOnce(
        `window:${key}`,
        `${label} asked for credentials; refused because there is no app window to ask in.`,
      );
      callback();
      return NO_TICKET;
    }
    // A later "no window" is worth a log line again.
    this.reported.delete(`window:${key}`);

    const id = (this.deps.newId ?? randomUUID)();
    const timer = (this.deps.setTimer ?? setTimeout)(
      () => this.expire(id),
      this.deps.timeoutMs ?? PROXY_AUTH_TIMEOUT_MS,
    );
    this.pending.set(id, {
      key,
      label,
      callbacks: new Set([callback]),
      target,
      timer,
    });
    this.openChanged();
    target.send({
      type: "open",
      id,
      host: challenge.host.slice(0, 255),
      port: challenge.port,
      realm: challenge.realm.slice(0, 200),
      scheme: challenge.scheme.slice(0, 40),
      retry: refusedBefore,
    });
    options.onWait?.();
    return this.ticket(id, callback);
  }

  /**
   * The window's answer. False for an unknown id (already answered, timed
   * out, or never asked): nothing happens then.
   */
  answer(id: string, answer: ProxyAuthAnswer["answer"]): boolean {
    const prompt = this.take(id);
    if (!prompt) return false;
    if (!answer) {
      this.quietUntil.set(prompt.key, this.now() + PROXY_AUTH_QUIET_MS);
      this.deps.log(
        `${prompt.label}: the user cancelled the credential prompt.`,
        "info",
      );
      for (const callback of prompt.callbacks) callback();
      return true;
    }
    this.quietUntil.delete(prompt.key);
    this.lastAnswer.set(prompt.key, "typed");
    if (answer.remember) {
      this.remembered.set(prompt.key, {
        username: answer.username,
        password: answer.password,
      });
    } else {
      this.remembered.delete(prompt.key);
    }
    this.deps.log(
      `${prompt.label}: credentials entered${answer.remember ? " (kept in memory until quit)" : ""}.`,
      "info",
    );
    for (const callback of prompt.callbacks)
      callback(answer.username, answer.password);
    return true;
  }

  /** On quit: refuses open prompts and forgets remembered answers. */
  clear(): void {
    for (const id of [...this.pending.keys()]) {
      const prompt = this.take(id);
      if (!prompt) continue;
      this.close(prompt, id);
      for (const callback of prompt.callbacks) callback();
    }
    this.remembered.clear();
    this.lastAnswer.clear();
    this.quietUntil.clear();
  }

  /** Open prompts (tests, diagnostics). */
  get openPrompts(): number {
    return this.pending.size;
  }

  private ticket(
    id: string,
    callback: ProxyAuthCallback,
  ): ProxyChallengeTicket {
    return {
      withdraw: () => {
        const prompt = this.pending.get(id);
        if (!prompt?.callbacks.delete(callback)) return;
        callback();
        if (prompt.callbacks.size > 0) return;
        this.take(id);
        this.close(prompt, id);
        this.deps.log(
          `${prompt.label}: the requests waiting for the credential prompt ended; prompt closed.`,
          "info",
        );
      },
    };
  }

  private expire(id: string): void {
    const prompt = this.pending.get(id);
    if (!prompt) return;
    this.pending.delete(id);
    this.openChanged();
    this.close(prompt, id);
    this.quietUntil.set(prompt.key, this.now() + PROXY_AUTH_QUIET_MS);
    this.deps.log(
      `${prompt.label}: no answer to the credential prompt in time; refused.`,
      "warn",
    );
    for (const callback of prompt.callbacks) callback();
  }

  private take(id: string): PendingPrompt | null {
    const prompt = this.pending.get(id);
    if (!prompt) return null;
    this.pending.delete(id);
    this.openChanged();
    (this.deps.clearTimer ?? clearTimeout)(
      prompt.timer as ReturnType<typeof setTimeout>,
    );
    return prompt;
  }

  private close(prompt: PendingPrompt, id: string): void {
    if (!prompt.target.isDestroyed()) prompt.target.send({ type: "close", id });
  }

  private openChanged(): void {
    const open = this.pending.size > 0;
    if (open === this.wasOpen) return;
    this.wasOpen = open;
    this.deps.onOpenChange?.(open);
  }

  private logOnce(
    key: string,
    message: string,
    level: ProxyAuthLogLevel = "warn",
  ): void {
    if (this.reported.has(key)) return;
    this.reported.add(key);
    this.deps.log(message, level);
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }
}

// --- The app's instance -------------------------------------------------------

let prompter: ProxyAuthPrompter | null = null;
const openListeners = new Set<(open: boolean) => void>();

/** Sets up the app's prompter (main/index.ts, once at start-up). */
export function configureProxyAuth(deps: ProxyAuthDeps): ProxyAuthPrompter {
  prompter?.clear();
  prompter = new ProxyAuthPrompter({
    ...deps,
    onOpenChange: (open) => {
      deps.onOpenChange?.(open);
      for (const listener of openListeners) listener(open);
    },
  });
  return prompter;
}

/** The app's prompter; null before start-up configured it. */
export function currentProxyAuth(): ProxyAuthPrompter | null {
  return prompter;
}

/**
 * Follows whether a credential prompt is open (a worker holds its request
 * time-outs meanwhile). Called at once with the current state.
 */
export function onProxyPromptOpenChange(
  listener: (open: boolean) => void,
): () => void {
  openListeners.add(listener);
  listener((prompter?.openPrompts ?? 0) > 0);
  return () => openListeners.delete(listener);
}

/** The window's answer (`proxy:authAnswer`). */
export function answerProxyAuth(
  id: string,
  answer: ProxyAuthAnswer["answer"],
): boolean {
  return prompter?.answer(id, answer) ?? false;
}
