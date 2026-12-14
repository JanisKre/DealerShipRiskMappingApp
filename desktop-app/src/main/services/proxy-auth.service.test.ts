import { describe, expect, it, vi } from "vitest";
import type { ProxyAuthPush } from "@shared/proxy-auth";
import { ProxyAuthAnswerSchema, ProxyAuthPushSchema } from "@shared/proxy-auth";
import {
  PROXY_AUTH_QUIET_MS,
  ProxyAuthPrompter,
  type ProxyAuthDeps,
  type ProxyAuthLogLevel,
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
  levels: ProxyAuthLogLevel[];
  opens: boolean[];
  timers: Map<number, () => void>;
  advance: (ms: number) => void;
  fireTimers: () => void;
  lastOpen: () => Extract<ProxyAuthPush, { type: "open" }>;
}

function setup(overrides: Partial<ProxyAuthDeps> = {}): Setup {
  const pushes: ProxyAuthPush[] = [];
  const logs: string[] = [];
  const levels: ProxyAuthLogLevel[] = [];
  const opens: boolean[] = [];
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
    promptTarget: () => window,
    log: (message, level) => {
      logs.push(message);
      levels.push(level);
    },
    onOpenChange: (open) => opens.push(open),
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
    levels,
    opens,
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

  it("refuses when there is no app window, logging once per proxy", () => {
    const s = setup({ promptTarget: () => null });
    const first = vi.fn();
    const second = vi.fn();
    s.prompter.handle(challenge, first);
    s.prompter.handle(challenge, second);
    expect(first).toHaveBeenCalledWith(undefined, undefined);
    expect(second).toHaveBeenCalledWith(undefined, undefined);
    expect(s.pushes).toEqual([]);
    expect(s.logs).toHaveLength(1);
    expect(s.logs[0]).toContain("no app window");
    expect(s.levels[0]).toBe("warn");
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
    const later = vi.fn();
    s.prompter.handle(challenge, later);
    expect(later).toHaveBeenCalledWith("jk", "pw");
    expect(s.pushes.filter((p) => p.type === "open")).toHaveLength(1);

    s.prompter.clear();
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
    // Chromium comes back with firstAttempt false: the remembered answer is
    // not reused, and the refusal is logged.
    const again = vi.fn();
    s.prompter.handle(challenge, again, { firstAttempt: false });
    expect(again).not.toHaveBeenCalled();
    expect(s.lastOpen().retry).toBe(true);
    expect(s.logs.join("\n")).toContain(
      "refused the credentials entered in the prompt",
    );
    // A first attempt later gets no remembered answer: it was forgotten.
    s.prompter.answer(s.lastOpen().id, null);
  });

  it("forgets remembered credentials the proxy refuses and says so", () => {
    const s = setup();
    s.prompter.handle(challenge, vi.fn());
    s.prompter.answer(s.lastOpen().id, {
      username: "jk",
      password: "old",
      remember: true,
    });
    const reused = vi.fn();
    s.prompter.handle(challenge, reused);
    expect(reused).toHaveBeenCalledWith("jk", "old");
    const refused = vi.fn();
    s.prompter.handle(challenge, refused, { firstAttempt: false });
    expect(refused).not.toHaveBeenCalled();
    expect(s.lastOpen().retry).toBe(true);
    expect(s.logs.join("\n")).toContain("refused the remembered credentials");
  });

  it("does not take a second context's first challenge as a refusal", () => {
    // Two contexts (the main process and a worker) ask right after each
    // other: both are first attempts, so the correct remembered answer
    // stays and nothing is reported as refused.
    const s = setup();
    s.prompter.handle(challenge, vi.fn());
    s.prompter.answer(s.lastOpen().id, {
      username: "jk",
      password: "pw",
      remember: true,
    });
    const worker = vi.fn();
    s.prompter.handle(challenge, worker, { firstAttempt: true });
    expect(worker).toHaveBeenCalledWith("jk", "pw");
    expect(s.pushes.filter((p) => p.type === "open")).toHaveLength(1);
    expect(s.logs.join("\n")).not.toContain("refused");
  });

  it("marks a refusal of credentials it did not give as a retry, without a refusal line", () => {
    const s = setup();
    s.prompter.handle(challenge, vi.fn(), { firstAttempt: false });
    // Nothing the prompt gave was refused (Chromium's own cached entry
    // was): no refusal line, but the prompt says the last sign-in failed.
    expect(s.lastOpen().retry).toBe(true);
    expect(s.logs.join("\n")).not.toContain("refused the");
    s.prompter.answer(s.lastOpen().id, null);
    s.advance(PROXY_AUTH_QUIET_MS + 1);
    s.prompter.handle(challenge, vi.fn());
    expect(s.lastOpen().retry).toBe(false);
  });

  it("refuses without a new prompt for a while after cancel or time-out", () => {
    const s = setup();
    s.prompter.handle(challenge, vi.fn());
    s.prompter.answer(s.lastOpen().id, null);
    const quiet = vi.fn();
    s.prompter.handle(challenge, quiet);
    s.prompter.handle(challenge, vi.fn());
    expect(quiet).toHaveBeenCalledWith(undefined, undefined);
    expect(s.pushes.filter((p) => p.type === "open")).toHaveLength(1);
    expect(
      s.logs.filter((l) => l.includes("without a new prompt")),
    ).toHaveLength(1);

    s.advance(PROXY_AUTH_QUIET_MS + 1);
    s.prompter.handle(challenge, vi.fn());
    expect(s.pushes.filter((p) => p.type === "open")).toHaveLength(2);
    s.fireTimers();
    const afterTimeout = vi.fn();
    s.prompter.handle(challenge, afterTimeout);
    expect(afterTimeout).toHaveBeenCalledWith(undefined, undefined);
    expect(s.pushes.filter((p) => p.type === "open")).toHaveLength(2);
  });

  it("closes a prompt once every request that waits on it has ended", () => {
    const s = setup();
    const a = vi.fn();
    const b = vi.fn();
    const waitA = vi.fn();
    const ticketA = s.prompter.handle(challenge, a, { onWait: waitA });
    const ticketB = s.prompter.handle(challenge, b, { onWait: vi.fn() });
    expect(waitA).toHaveBeenCalledTimes(1);
    const { id } = s.lastOpen();
    expect(s.opens).toEqual([true]);

    ticketA.withdraw();
    expect(a).toHaveBeenCalledWith(undefined, undefined);
    expect(s.prompter.openPrompts).toBe(1);
    ticketA.withdraw();
    expect(a).toHaveBeenCalledTimes(1);

    ticketB.withdraw();
    expect(b).toHaveBeenCalledWith(undefined, undefined);
    expect(s.prompter.openPrompts).toBe(0);
    expect(s.pushes.at(-1)).toEqual({ type: "close", id });
    expect(s.timers.size).toBe(0);
    expect(s.opens).toEqual([true, false]);
    // Not a cancel: the next request asks again at once.
    s.prompter.handle(challenge, vi.fn());
    expect(s.prompter.openPrompts).toBe(1);
  });

  it("does nothing when an answered request withdraws", () => {
    const s = setup();
    const callback = vi.fn();
    const ticket = s.prompter.handle(challenge, callback);
    s.prompter.answer(s.lastOpen().id, {
      username: "jk",
      password: "pw",
      remember: false,
    });
    ticket.withdraw();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith("jk", "pw");
  });

  it("logs routine outcomes at info and refusals at warn", () => {
    const s = setup();
    s.prompter.handle(challenge, vi.fn());
    s.prompter.answer(s.lastOpen().id, {
      username: "jk",
      password: "pw",
      remember: false,
    });
    expect(s.levels.at(-1)).toBe("info");
    s.prompter.handle(challenge, vi.fn(), { firstAttempt: false });
    expect(s.levels.at(-1)).toBe("warn");
    s.prompter.answer(s.lastOpen().id, null);
    expect(s.levels.at(-1)).toBe("info");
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
