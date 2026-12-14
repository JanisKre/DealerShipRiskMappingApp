import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProxyAuthPush } from "@shared/proxy-auth";
import { PROXY_AUTH_MISSING } from "@shared/proxy-auth";
import {
  fetchWithResilience,
  holdHeaderTimeouts,
  ProxyAuthError,
  setHttpTransport,
  type HttpTransport,
} from "./http.service";
import { withAbortSignal } from "../analysis/job-signal";
import {
  ProxyAuthPrompter,
  type ProxyAuthCallback,
} from "./proxy-auth.service";
import {
  electronSignInRequest,
  isProxyChallenge,
  ProxySignInScheduler,
  signInToProxy,
  usesHttpProxy,
  withProxySignIn,
  type SignInAuthInfo,
  type SignInDeps,
  type SignInHandlers,
} from "./proxy-signin.service";

afterEach(() => {
  setHttpTransport(null);
  vi.useRealTimers();
});

const proxyAuth: SignInAuthInfo = {
  isProxy: true,
  scheme: "basic",
  host: "proxy.corp.example",
  port: 8080,
  realm: "Corp",
};

function challengeResponse(): Response {
  return new Response("", {
    status: 407,
    headers: { "Proxy-Authenticate": 'Basic realm="Corp"' },
  });
}

/** A fake `net.request`: the test drives its events. */
function fakeOpen(): {
  open: SignInDeps["open"];
  urls: string[];
  handlers: () => SignInHandlers;
  aborted: () => number;
} {
  const urls: string[] = [];
  let current: SignInHandlers | null = null;
  let aborts = 0;
  return {
    urls,
    open: (url, handlers) => {
      urls.push(url);
      current = handlers;
      return { abort: () => aborts++ };
    },
    handlers: () => {
      if (!current) throw new Error("no request");
      return current;
    },
    aborted: () => aborts,
  };
}

/** A prompter with a fake window; answers come from the test. */
function prompterWithWindow(): {
  prompter: ProxyAuthPrompter;
  pushes: ProxyAuthPush[];
  openId: () => string;
} {
  const pushes: ProxyAuthPush[] = [];
  let n = 1;
  const prompter = new ProxyAuthPrompter({
    promptAllowed: () => true,
    promptTarget: () => ({
      send: (push) => pushes.push(push),
      isDestroyed: () => false,
    }),
    log: () => undefined,
    newId: () => `00000000-0000-4000-8000-${String(n++).padStart(12, "0")}`,
  });
  return {
    prompter,
    pushes,
    openId: () => {
      const open = pushes.filter((p) => p.type === "open").at(-1);
      if (!open) throw new Error("no prompt");
      return open.id;
    },
  };
}

describe("electronSignInRequest", () => {
  it("asks the network, not the HTTP cache, with a HEAD and no redirects", () => {
    const options: unknown[] = [];
    const fake = { on: vi.fn(), end: vi.fn(), abort: vi.fn() };
    const open = electronSignInRequest((o) => {
      options.push(o);
      return fake as never;
    });
    open("https://tiles.example/", {
      login: () => undefined,
      response: () => undefined,
      redirect: () => undefined,
      error: () => undefined,
    });
    // A cached 301 from the origin once passed for a sign-in.
    expect(options[0]).toMatchObject({
      method: "HEAD",
      redirect: "manual",
      cache: "no-store",
    });
    expect(fake.end).toHaveBeenCalledOnce();
  });
});

describe("isProxyChallenge", () => {
  it("is a 407 with Proxy-Authenticate only", () => {
    expect(isProxyChallenge(challengeResponse())).toBe(true);
    expect(isProxyChallenge(new Response("", { status: 407 }))).toBe(false);
    expect(isProxyChallenge(new Response("", { status: 401 }))).toBe(false);
  });
});

describe("usesHttpProxy", () => {
  it("reads Chromium's proxy list", () => {
    expect(usesHttpProxy("DIRECT")).toBe(false);
    expect(usesHttpProxy("SOCKS5 127.0.0.1:1080")).toBe(false);
    expect(usesHttpProxy("PROXY proxy.corp.example:8080; DIRECT")).toBe(true);
    expect(usesHttpProxy("DIRECT; HTTPS proxy.corp.example:443")).toBe(true);
  });
});

describe("signInToProxy", () => {
  it("asks the prompter, holds the time-out while the user is asked, and signs in", async () => {
    const net = fakeOpen();
    const handle = vi.fn<ProxyAuthPrompter["handle"]>(
      (_challenge, _callback, options) => {
        options?.onWait?.();
        return { withdraw: vi.fn() };
      },
    );
    const release = vi.fn();
    const hooks = { holdTimeout: vi.fn(() => release) };
    const outcome = signInToProxy(
      "https://nominatim.example/search?q=secret",
      { open: net.open, prompter: () => ({ handle }) },
      null,
      hooks,
    );
    // Only the origin is asked for, never the path or query.
    expect(net.urls).toEqual(["https://nominatim.example/"]);

    const chromium = vi.fn();
    net.handlers().login(proxyAuth, chromium);
    expect(handle).toHaveBeenCalledWith(
      {
        host: "proxy.corp.example",
        port: 8080,
        realm: "Corp",
        scheme: "basic",
      },
      expect.any(Function),
      expect.objectContaining({ firstAttempt: true }),
    );
    expect(hooks.holdTimeout).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();

    // The user answers: the hold ends and Chromium gets the answer.
    const answer = handle.mock.calls[0]![1] as ProxyAuthCallback;
    answer("jk", "pw");
    expect(chromium).toHaveBeenCalledWith("jk", "pw");
    expect(release).toHaveBeenCalledTimes(1);

    net.handlers().response(200);
    await expect(outcome).resolves.toBe("signed-in");
  });

  it("passes a later challenge of the same request as a refusal", async () => {
    const net = fakeOpen();
    const handle = vi.fn<ProxyAuthPrompter["handle"]>(() => ({
      withdraw: vi.fn(),
    }));
    const outcome = signInToProxy("https://a.example/", {
      open: net.open,
      prompter: () => ({ handle }),
    });
    net.handlers().login(proxyAuth, vi.fn());
    net.handlers().login(proxyAuth, vi.fn());
    expect(handle.mock.calls.map((call) => call[2]?.firstAttempt)).toEqual([
      true,
      false,
    ]);
    // The refused CONNECT: a 407 response, then the request's error.
    net.handlers().response(407);
    net.handlers().error(new Error("net::ERR_TUNNEL_CONNECTION_FAILED"));
    await expect(outcome).resolves.toBe("refused");
  });

  it("refuses a server's own challenge and counts a redirect as signed in", async () => {
    const net = fakeOpen();
    const handle = vi.fn<ProxyAuthPrompter["handle"]>();
    const outcome = signInToProxy("http://a.example/x", {
      open: net.open,
      prompter: () => ({ handle }),
    });
    const chromium = vi.fn();
    net.handlers().login({ ...proxyAuth, isProxy: false }, chromium);
    expect(chromium).toHaveBeenCalledWith();
    expect(handle).not.toHaveBeenCalled();
    net.handlers().redirect();
    await expect(outcome).resolves.toBe("signed-in");
  });

  it("refuses every challenge without a prompter and reports a network failure", async () => {
    const net = fakeOpen();
    const outcome = signInToProxy("https://a.example/", {
      open: net.open,
      prompter: () => null,
    });
    const chromium = vi.fn();
    net.handlers().login(proxyAuth, chromium);
    expect(chromium).toHaveBeenCalledWith();
    net.handlers().response(407);
    await expect(outcome).resolves.toBe("refused");

    const second = fakeOpen();
    const failed = signInToProxy("https://a.example/", {
      open: second.open,
      prompter: () => null,
    });
    second.handlers().error(new Error("net::ERR_PROXY_CONNECTION_FAILED"));
    await expect(failed).resolves.toBe("failed");
    await expect(
      signInToProxy("file:///etc/passwd", {
        open: second.open,
        prompter: () => null,
      }),
    ).resolves.toBe("failed");
  });

  it("ends on abort: the request is aborted and its challenge withdrawn", async () => {
    const net = fakeOpen();
    const withdraw = vi.fn();
    const release = vi.fn();
    const handle = vi.fn<ProxyAuthPrompter["handle"]>((_c, _cb, options) => {
      options?.onWait?.();
      return { withdraw };
    });
    const controller = new AbortController();
    const outcome = signInToProxy(
      "https://a.example/",
      { open: net.open, prompter: () => ({ handle }) },
      controller.signal,
      { holdTimeout: () => release },
    );
    net.handlers().login(proxyAuth, vi.fn());
    controller.abort(new DOMException("cancelled", "AbortError"));
    await expect(outcome).rejects.toMatchObject({ name: "AbortError" });
    expect(net.aborted()).toBe(1);
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
    // A late event changes nothing.
    net.handlers().response(200);
  });

  it("does not start when the signal is already aborted", async () => {
    const net = fakeOpen();
    const controller = new AbortController();
    controller.abort(new DOMException("cancelled", "AbortError"));
    await expect(
      signInToProxy(
        "https://a.example/",
        { open: net.open, prompter: () => null },
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(net.urls).toEqual([]);
  });
});

describe("withProxySignIn", () => {
  it("passes other responses through untouched", async () => {
    const base = vi.fn<HttpTransport>(async () => new Response("ok"));
    const signIn = vi.fn();
    const transport = withProxySignIn(base, signIn);
    const response = await transport("https://a.example/", {});
    expect(await response.text()).toBe("ok");
    expect(signIn).not.toHaveBeenCalled();
  });

  it("signs in once on a proxy's 407 and sends the request again", async () => {
    const first = challengeResponse();
    const cancel = vi.spyOn(first.body!, "cancel");
    const base = vi
      .fn<HttpTransport>()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(new Response("ok"));
    const signIn = vi.fn(async () => "signed-in" as const);
    const transport = withProxySignIn(base, signIn);
    const hooks = { holdTimeout: () => () => undefined };
    const signal = new AbortController().signal;
    const response = await transport(
      "https://a.example/x",
      { method: "POST", body: "{}", signal },
      hooks,
    );
    expect(await response.text()).toBe("ok");
    expect(cancel).toHaveBeenCalled();
    expect(signIn).toHaveBeenCalledWith("https://a.example/x", signal, hooks);
    expect(base).toHaveBeenCalledTimes(2);
  });

  it("ends with a typed error when the sign-in is refused or does not help", async () => {
    const refused = withProxySignIn(
      async () => challengeResponse(),
      async () => "refused",
    );
    await expect(refused("https://a.example/", {})).rejects.toBeInstanceOf(
      ProxyAuthError,
    );

    const stillRefused = withProxySignIn(
      async () => challengeResponse(),
      async () => "signed-in",
    );
    await expect(stillRefused("https://a.example/", {})).rejects.toMatchObject({
      status: 407,
      message: expect.stringContaining(PROXY_AUTH_MISSING),
    });
  });

  it("does not sign in for a body that cannot be sent twice", async () => {
    const signIn = vi.fn();
    const transport = withProxySignIn(async () => challengeResponse(), signIn);
    await expect(
      transport("https://a.example/", {
        method: "POST",
        body: new ReadableStream(),
      }),
    ).rejects.toBeInstanceOf(ProxyAuthError);
    expect(signIn).not.toHaveBeenCalled();
  });

  it("is not retried by fetchWithResilience", async () => {
    const base = vi.fn<HttpTransport>(async () => challengeResponse());
    setHttpTransport(withProxySignIn(base, async () => "refused"));
    await expect(
      fetchWithResilience("https://a.example/", {}, { backoffMs: 0 }),
    ).rejects.toBeInstanceOf(ProxyAuthError);
    expect(base).toHaveBeenCalledTimes(1);
  });
});

describe("proxy sign-in through fetchWithResilience", () => {
  /** The transport the app installs, over fakes. */
  function install(): {
    net: ReturnType<typeof fakeOpen>;
    window: ReturnType<typeof prompterWithWindow>;
    base: ReturnType<typeof vi.fn<HttpTransport>>;
  } {
    const net = fakeOpen();
    const window = prompterWithWindow();
    const base = vi
      .fn<HttpTransport>()
      .mockResolvedValueOnce(challengeResponse())
      .mockResolvedValue(new Response("ok"));
    setHttpTransport(
      withProxySignIn(base, (url, signal, hooks) =>
        signInToProxy(
          url,
          { open: net.open, prompter: () => window.prompter },
          signal,
          hooks,
        ),
      ),
    );
    return { net, window, base };
  }

  it("does not time out while the prompt is open", async () => {
    vi.useFakeTimers();
    const { net, window, base } = install();
    const request = fetchWithResilience(
      "https://a.example/",
      {},
      { timeoutMs: 15_000 },
    );
    await vi.advanceTimersByTimeAsync(0);
    net.handlers().login(proxyAuth, vi.fn());
    expect(window.prompter.openPrompts).toBe(1);

    // The user takes longer than the header time-out.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(net.aborted()).toBe(0);
    window.prompter.answer(window.openId(), {
      username: "jk",
      password: "pw",
      remember: false,
    });
    net.handlers().response(200);
    const response = await request;
    expect(await response.text()).toBe("ok");
    expect(base).toHaveBeenCalledTimes(2);
  });

  it("closes the prompt when the job that asked is cancelled", async () => {
    vi.useFakeTimers();
    const { net, window } = install();
    const job = new AbortController();
    const request = withAbortSignal(job.signal, () =>
      fetchWithResilience("https://a.example/"),
    );
    const assertion = expect(request).rejects.toMatchObject({
      name: "AbortError",
    });
    await vi.advanceTimersByTimeAsync(0);
    net.handlers().login(proxyAuth, vi.fn());
    const id = window.openId();
    job.abort(new DOMException("cancelled", "AbortError"));
    await assertion;
    expect(window.prompter.openPrompts).toBe(0);
    expect(window.pushes.at(-1)).toEqual({ type: "close", id });
  });

  it("times out as usual when the proxy does not answer the handshake", async () => {
    vi.useFakeTimers();
    install();
    const request = fetchWithResilience(
      "https://a.example/",
      {},
      { timeoutMs: 1_000, retries: 0 },
    );
    const assertion = expect(request).rejects.toMatchObject({ timedOut: true });
    await vi.advanceTimersByTimeAsync(1_000);
    await assertion;
  });
});

describe("holdHeaderTimeouts", () => {
  it("holds every request's header time-out until released", async () => {
    vi.useFakeTimers();
    setHttpTransport(
      (_input, init) =>
        new Promise<Response>((resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
          setTimeout(() => resolve(new Response("late")), 2_800);
        }),
    );
    const release = holdHeaderTimeouts();
    const request = fetchWithResilience(
      "https://a.example/",
      {},
      { timeoutMs: 1_000, retries: 0 },
    );
    await vi.advanceTimersByTimeAsync(2_000);
    release();
    // The time-out starts over in full after the release (until 3 s), so
    // the answer at 2.8 s is in time.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await (await request).text()).toBe("late");
  });

  it("lets a request time out after the hold ends", async () => {
    vi.useFakeTimers();
    setHttpTransport(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    const request = fetchWithResilience(
      "https://a.example/",
      {},
      { timeoutMs: 1_000, retries: 0 },
    );
    const assertion = expect(request).rejects.toMatchObject({ timedOut: true });
    const release = holdHeaderTimeouts();
    await vi.advanceTimersByTimeAsync(5_000);
    release();
    release();
    await vi.advanceTimersByTimeAsync(1_000);
    await assertion;
  });
});

describe("ProxySignInScheduler", () => {
  function scheduler(proxy: string | Error = "PROXY proxy.corp.example:8080"): {
    s: ProxySignInScheduler;
    probe: ReturnType<typeof vi.fn<(url: string) => Promise<undefined>>>;
    log: ReturnType<typeof vi.fn>;
    advance: (ms: number) => number;
  } {
    let now = 0;
    const probe = vi.fn<(url: string) => Promise<undefined>>(
      async () => undefined,
    );
    const log = vi.fn();
    const s = new ProxySignInScheduler({
      resolveProxy: async () => {
        if (proxy instanceof Error) throw proxy;
        return proxy;
      },
      probe,
      log,
      now: () => now,
      minIntervalMs: 60_000,
    });
    return { s, probe, log, advance: (ms: number) => (now += ms) };
  }

  it("leaves directly reached hosts alone", async () => {
    const { s, probe } = scheduler("DIRECT");
    await s.ensure("https://tile.example/1/2/3.png");
    expect(probe).not.toHaveBeenCalled();
    const failing = scheduler(new Error("no proxy service"));
    await failing.s.ensure("https://tile.example/");
    expect(failing.probe).not.toHaveBeenCalled();
    await s.ensure("data:image/png;base64,AAAA");
  });

  it("signs in once per proxy and not again within the interval", async () => {
    const { s, probe, advance } = scheduler();
    await Promise.all([
      s.ensure("https://a.tile.example/1/2/3.png"),
      s.ensure("https://b.tile.example/1/2/3.png"),
    ]);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(probe).toHaveBeenCalledWith("https://a.tile.example/");
    await s.ensure("https://a.tile.example/4/5/6.png");
    expect(probe).toHaveBeenCalledTimes(1);
    advance(60_001);
    await s.ensure("https://a.tile.example/4/5/6.png");
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it("logs a failed sign-in instead of throwing", async () => {
    const { s, probe, log } = scheduler();
    probe.mockRejectedValueOnce(new Error("PROXY_AUTH_MISSING: cancelled"));
    await expect(s.ensure("https://tile.example/")).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("tile.example"));
  });
});
