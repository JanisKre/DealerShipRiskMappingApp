import { describe, expect, it, vi } from "vitest";
import type { ProxyAuthPush } from "@shared/proxy-auth";
import { ProxyAuthAnswerSchema, ProxyAuthPushSchema } from "@shared/proxy-auth";
import {
  PROXY_AUTH_REJECTED_WITHIN_MS,
  ProxyAuthPrompter,
  type ProxyAuthDeps,
} from "./proxy-auth.service";

const challenge = {
  host: "proxy.corp.example",
  port: 8080,
  realm: "Corp",
  scheme: "basic",
};

/** A prompter with a fake window, fake timers and a fake clock. */
interface Setup {
  prompter: ProxyAuthPrompter;
  pushes: ProxyAuthPush[];
  logs: string[];
  timers: Map<number, () => void>;
  advance: (ms: number) => void;
  fireTimers: () => void;
  lastOpen: () => Extract<ProxyAuthPush, { type: "open" }>;
}

function setup(overrides: Partial<ProxyAuthDeps> = {}): Setup {
  const pushes: ProxyAuthPush[] = [];
  const logs: string[] = [];
  const timers = new Map<number, () => void>();
  let nextTimer = 1;
  let nextId = 1;
  let now = 1_000_000;
  const window = {
    destroyed: false,
    send: (push: ProxyAuthPush) => pushes.push(push),
    isDestroyed: () => window.destroyed,
  };
  const deps: ProxyAuthDeps = {
    promptAllowed: () => true,
    focusedTarget: () => window,
    log: (message) => logs.push(message),
    newId: () =>
      `00000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`,
    now: () => now,
    timeoutMs: 120_000,
    setTimer: (fn) => {
      const id = nextTimer++;
      timers.set(id, fn);
      return id;
    },
    clearTimer: (handle) => timers.delete(handle as number),
    ...overrides,
  };
  const prompter = new ProxyAuthPrompter(deps);
  return {
    prompter,
    pushes,
    logs,
    timers,
    advance: (ms: number) => {
      now += ms;
    },
    fireTimers: () => {
      for (const [id, fn] of [...timers]) {
        timers.delete(id);
        fn();
      }
    },
    lastOpen: () => {
      const open = pushes.filter((p) => p.type === "open").at(-1);
      if (!open || open.type !== "open") throw new Error("no prompt");
      return open;
    },
  };
}

describe("proxy credential prompt", () => {
  it("asks the focused window and answers the callback once", () => {
    const s = setup();
    const callback = vi.fn();
    s.prompter.handle(challenge, callback);
    const open = s.lastOpen();
    expect(ProxyAuthPushSchema.safeParse(open).success).toBe(true);
    expect(open).toMatchObject({
      host: "proxy.corp.example",
      port: 8080,
      realm: "Corp",
      scheme: "basic",
      retry: false,
    });
    expect(callback).not.toHaveBeenCalled();

    const answer = { username: "jk", password: "s3cret", remember: false };
    expect(s.prompter.answer(open.id, answer)).toBe(true);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith("jk", "s3cret");

    // A second answer to the same prompt, and the late time-out, do nothing.
    expect(s.prompter.answer(open.id, answer)).toBe(false);
    s.fireTimers();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(s.prompter.openPrompts).toBe(0);
  });

  it("refuses on cancel", () => {
    const s = setup();
    const callback = vi.fn();
    s.prompter.handle(challenge, callback);
    expect(s.prompter.answer(s.lastOpen().id, null)).toBe(true);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith(undefined, undefined);
  });

  it("refuses after the time-out and closes the prompt in the window", () => {
    const s = setup();
    const callback = vi.fn();
    s.prompter.handle(challenge, callback);
    const { id } = s.lastOpen();
    s.fireTimers();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith(undefined, undefined);
    expect(s.pushes.at(-1)).toEqual({ type: "close", id });
    // The answer after the time-out reaches nobody.
    expect(
      s.prompter.answer(id, { username: "a", password: "b", remember: true }),
    ).toBe(false);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(s.logs.join("\n")).toContain("no answer");
  });

  it("refuses at once when the policy switches the prompt off, logging once", () => {
    const s = setup({ promptAllowed: () => false });
    const first = vi.fn();
    const second = vi.fn();
    s.prompter.handle(challenge, first);
    s.prompter.handle(challenge, second);
    expect(first).toHaveBeenCalledWith(undefined, undefined);
    expect(second).toHaveBeenCalledWith(undefined, undefined);
    expect(s.pushes).toEqual([]);
    expect(s.logs).toHaveLength(1);
    expect(s.logs[0]).toContain("proxy.prompt");
  });

  it("refuses when no app window is focused", () => {
    const s = setup({ focusedTarget: () => null });
    const callback = vi.fn();
    s.prompter.handle(challenge, callback);
    expect(callback).toHaveBeenCalledWith(undefined, undefined);
    expect(s.pushes).toEqual([]);
    expect(s.logs[0]).toContain("no app window is focused");
  });

  it("lets challenges of the same proxy wait for one answer", () => {
    const s = setup();
    const a = vi.fn();
    const b = vi.fn();
    s.prompter.handle(challenge, a);
    s.prompter.handle(challenge, b);
    expect(s.pushes.filter((p) => p.type === "open")).toHaveLength(1);
    s.prompter.answer(s.lastOpen().id, {
      username: "jk",
      password: "pw",
      remember: false,
    });
    expect(a).toHaveBeenCalledWith("jk", "pw");
    expect(b).toHaveBeenCalledWith("jk", "pw");
  });

  it("remembers an answer in memory only when asked to, and forgets it on quit", () => {
    const s = setup();
    s.prompter.handle(challenge, vi.fn());
    s.prompter.answer(s.lastOpen().id, {
      username: "jk",
      password: "pw",
      remember: true,
    });
    s.advance(PROXY_AUTH_REJECTED_WITHIN_MS + 1);
    const later = vi.fn();
    s.prompter.handle(challenge, later);
    expect(later).toHaveBeenCalledWith("jk", "pw");
    expect(s.pushes.filter((p) => p.type === "open")).toHaveLength(1);

    s.prompter.clear();
    s.advance(PROXY_AUTH_REJECTED_WITHIN_MS + 1);
    const afterQuit = vi.fn();
    s.prompter.handle(challenge, afterQuit);
    expect(afterQuit).not.toHaveBeenCalled();
    expect(s.pushes.filter((p) => p.type === "open")).toHaveLength(2);
  });

  it("does not remember without the option", () => {
    const s = setup();
    s.prompter.handle(challenge, vi.fn());
    s.prompter.answer(s.lastOpen().id, {
      username: "jk",
      password: "pw",
      remember: false,
    });
    s.advance(PROXY_AUTH_REJECTED_WITHIN_MS + 1);
    const later = vi.fn();
    s.prompter.handle(challenge, later);
    expect(later).not.toHaveBeenCalled();
    expect(s.lastOpen().retry).toBe(false);
  });

  it("asks again, marked as a retry, when the proxy turns an answer down", () => {
    const s = setup();
    s.prompter.handle(challenge, vi.fn());
    s.prompter.answer(s.lastOpen().id, {
      username: "jk",
      password: "wrong",
      remember: true,
    });
    // Chromium comes straight back: the remembered answer is not reused.
    const again = vi.fn();
    s.prompter.handle(challenge, again);
    expect(again).not.toHaveBeenCalled();
    expect(s.lastOpen().retry).toBe(true);
  });

  it("refuses open prompts on quit and closes them in the window", () => {
    const s = setup();
    const callback = vi.fn();
    s.prompter.handle(challenge, callback);
    const { id } = s.lastOpen();
    s.prompter.clear();
    expect(callback).toHaveBeenCalledWith(undefined, undefined);
    expect(s.pushes.at(-1)).toEqual({ type: "close", id });
    expect(s.timers.size).toBe(0);
  });

  it("never writes the user name or the password to the log", () => {
    const s = setup();
    s.prompter.handle(challenge, vi.fn());
    s.prompter.answer(s.lastOpen().id, {
      username: "jk-user",
      password: "pw-secret",
      remember: true,
    });
    s.prompter.handle(challenge, vi.fn());
    s.prompter.answer(s.lastOpen().id, null);
    s.prompter.handle(challenge, vi.fn());
    s.fireTimers();
    const log = s.logs.join("\n");
    expect(log).not.toContain("pw-secret");
    expect(log).not.toContain("jk-user");
    expect(log).toContain("proxy.corp.example:8080");
  });
});

describe("proxy answer schema", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  it("accepts an answer or a cancel", () => {
    expect(ProxyAuthAnswerSchema.safeParse({ id, answer: null }).success).toBe(
      true,
    );
    expect(
      ProxyAuthAnswerSchema.safeParse({
        id,
        answer: { username: "a", password: "", remember: false },
      }).success,
    ).toBe(true);
  });

  it("rejects an empty user name, extra keys and a bad id", () => {
    expect(
      ProxyAuthAnswerSchema.safeParse({
        id,
        answer: { username: "", password: "x", remember: false },
      }).success,
    ).toBe(false);
    expect(
      ProxyAuthAnswerSchema.safeParse({
        id,
        answer: { username: "a", password: "x", remember: false, store: true },
      }).success,
    ).toBe(false);
    expect(
      ProxyAuthAnswerSchema.safeParse({ id: "1", answer: null }).success,
    ).toBe(false);
  });
});
