import { randomUUID } from "crypto";
import {
  PROXY_AUTH_TIMEOUT_MS,
  type ProxyAuthAnswer,
  type ProxyAuthPush,
} from "@shared/proxy-auth";

/**
 * Proxy credential prompt (shared/proxy-auth.ts, docs/admin-guide.md).
 *
 * Chromium asks for credentials through `app.on("login")` when a proxy
 * answers 407 with Basic or Digest; integrated authentication (NTLM,
 * Kerberos, Negotiate) never gets here. The rules:
 *
 * - The policy's `proxy.prompt: false` refuses every such challenge, as
 *   before the prompt existed, and logs why.
 * - Without a focused app window nobody can be asked: refused.
 * - Otherwise the focused window gets a prompt. Challenges of the same
 *   proxy that arrive while it is open wait for the same answer.
 * - Every Chromium callback is answered exactly once: with the user's
 *   answer, with a refusal on "Cancel", after the time-out, or when the
 *   app quits.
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

export interface ProxyAuthDeps {
  /** false when the policy switched the prompt off (`proxy.prompt`). */
  promptAllowed: () => boolean;
  /** The focused app window, or null. */
  focusedTarget: () => ProxyPromptTarget | null;
  log: (message: string) => void;
  newId?: () => string;
  now?: () => number;
  timeoutMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

/**
 * A challenge that comes back this soon after an answer means the proxy
 * turned the credentials down (Chromium keeps accepted ones itself).
 */
export const PROXY_AUTH_REJECTED_WITHIN_MS = 10_000;

interface PendingPrompt {
  key: string;
  label: string;
  callbacks: ProxyAuthCallback[];
  target: ProxyPromptTarget;
  timer: unknown;
}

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
  /** When each proxy was last answered (for the "rejected" check). */
  private readonly answeredAt = new Map<string, number>();
  /** Refusals already logged, so a retrying request logs once. */
  private readonly reported = new Set<string>();

  constructor(private readonly deps: ProxyAuthDeps) {}

  /** Handles one `login` challenge of a proxy. */
  handle(challenge: ProxyChallenge, rawCallback: ProxyAuthCallback): void {
    const callback = once(rawCallback);
    const key = `${challenge.scheme}|${challenge.host}:${challenge.port}|${challenge.realm}`;
    const label = `Proxy ${challenge.host}:${challenge.port} (${challenge.scheme})`;

    if (!this.deps.promptAllowed()) {
      this.logOnce(
        `policy:${key}`,
        `${label} asked for credentials; refused because the policy switches the prompt off (proxy.prompt). Ask IT for a proxy exception or integrated auth (see the admin guide).`,
      );
      callback();
      return;
    }

    const recent = this.recentlyAnswered(key);
    const remembered = this.remembered.get(key);
    if (remembered) {
      if (!recent) {
        this.answeredAt.set(key, this.now());
        callback(remembered.username, remembered.password);
        return;
      }
      // The proxy turned the remembered answer down: ask again.
      this.remembered.delete(key);
      this.deps.log(
        `${label} refused the remembered credentials; asking again.`,
      );
    }

    for (const prompt of this.pending.values()) {
      if (prompt.key === key) {
        prompt.callbacks.push(callback);
        return;
      }
    }

    const target = this.deps.focusedTarget();
    if (!target || target.isDestroyed()) {
      this.deps.log(
        `${label} asked for credentials; refused because no app window is focused to ask in.`,
      );
      callback();
      return;
    }

    const id = (this.deps.newId ?? randomUUID)();
    const timer = (this.deps.setTimer ?? setTimeout)(
      () => this.expire(id),
      this.deps.timeoutMs ?? PROXY_AUTH_TIMEOUT_MS,
    );
    this.pending.set(id, { key, label, callbacks: [callback], target, timer });
    target.send({
      type: "open",
      id,
      host: challenge.host.slice(0, 255),
      port: challenge.port,
      realm: challenge.realm.slice(0, 200),
      scheme: challenge.scheme.slice(0, 40),
      retry: recent,
    });
  }

  /**
   * The window's answer. False for an unknown id (already answered, timed
   * out, or never asked): nothing happens then.
   */
  answer(id: string, answer: ProxyAuthAnswer["answer"]): boolean {
    const prompt = this.take(id);
    if (!prompt) return false;
    if (!answer) {
      this.deps.log(
        `${prompt.label}: the user cancelled the credential prompt.`,
      );
      for (const callback of prompt.callbacks) callback();
      return true;
    }
    this.answeredAt.set(prompt.key, this.now());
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
    this.answeredAt.clear();
  }

  /** Open prompts (tests, diagnostics). */
  get openPrompts(): number {
    return this.pending.size;
  }

  private expire(id: string): void {
    const prompt = this.pending.get(id);
    if (!prompt) return;
    this.pending.delete(id);
    this.close(prompt, id);
    this.deps.log(
      `${prompt.label}: no answer to the credential prompt in time; refused.`,
    );
    for (const callback of prompt.callbacks) callback();
  }

  private take(id: string): PendingPrompt | null {
    const prompt = this.pending.get(id);
    if (!prompt) return null;
    this.pending.delete(id);
    (this.deps.clearTimer ?? clearTimeout)(
      prompt.timer as ReturnType<typeof setTimeout>,
    );
    return prompt;
  }

  private close(prompt: PendingPrompt, id: string): void {
    if (!prompt.target.isDestroyed()) prompt.target.send({ type: "close", id });
  }

  private recentlyAnswered(key: string): boolean {
    const at = this.answeredAt.get(key);
    return at != null && this.now() - at < PROXY_AUTH_REJECTED_WITHIN_MS;
  }

  private logOnce(key: string, message: string): void {
    if (this.reported.has(key)) return;
    this.reported.add(key);
    this.deps.log(message);
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }
}

// --- The app's instance -------------------------------------------------------

let prompter: ProxyAuthPrompter | null = null;

/** Sets up the app's prompter (main/index.ts, once at start-up). */
export function configureProxyAuth(deps: ProxyAuthDeps): ProxyAuthPrompter {
  prompter?.clear();
  prompter = new ProxyAuthPrompter(deps);
  return prompter;
}

/** The window's answer (`proxy:authAnswer`). */
export function answerProxyAuth(
  id: string,
  answer: ProxyAuthAnswer["answer"],
): boolean {
  return prompter?.answer(id, answer) ?? false;
}
