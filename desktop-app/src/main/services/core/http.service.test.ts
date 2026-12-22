import { afterEach, describe, expect, it, vi } from "vitest";
import { setConfiguredEgressHosts, setEgressEnforced } from "./egress";
import {
  EgressBlockedError,
  electronNetTransport,
  fetchWithResilience,
  parseRetryAfter,
  readBodyLimited,
  readTextLimited,
  setHttpTransport,
  setUserAgent,
} from "./http.service";

afterEach(() => {
  setHttpTransport(null);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the host check", () => {
  afterEach(() => {
    setEgressEnforced(false);
    setConfiguredEgressHosts(null);
  });

  it("sends nothing to a host the app does not know, and does not retry", async () => {
    setEgressEnforced(true);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("ok"));

    const request = fetchWithResilience(
      "https://unlisted.example/collect?data=secret",
      {},
      { backoffMs: 0 },
    );

    await expect(request).rejects.toBeInstanceOf(EgressBlockedError);
    await expect(request).rejects.toThrow(/^EGRESS_BLOCKED: unlisted\.example/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends to built-in services, this computer and saved addresses", async () => {
    setEgressEnforced(true);
    setConfiguredEgressHosts(() => ["ai.corp.example"]);
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response("ok"));

    for (const url of [
      "https://api.github.com/repos/x/y/releases/latest",
      "http://localhost:11434/api/tags",
      "https://ai.corp.example/v1/models",
    ])
      expect((await fetchWithResilience(url)).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("refuses plain HTTP beyond this computer, also to a saved address", async () => {
    setEgressEnforced(true);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    setConfiguredEgressHosts(() => ["ai.corp.example"]);
    const fetchMock = vi.spyOn(globalThis, "fetch");

    await expect(
      fetchWithResilience("http://ai.corp.example/v1/models"),
    ).rejects.toBeInstanceOf(EgressBlockedError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("fetchWithResilience", () => {
  it("retries transient GET responses and eventually returns the response", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));

    const response = await fetchWithResilience(
      "https://example.test",
      {},
      {
        backoffMs: 0,
      },
    );

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not retry POST requests by default", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("busy", { status: 503 }));

    const response = await fetchWithResilience(
      "https://example.test",
      { method: "POST" },
      { backoffMs: 0 },
    );

    expect(response.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("turns a timeout into a typed error", async () => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, "fetch").mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("aborted", "AbortError"));
          });
        }),
    );

    const request = fetchWithResilience(
      "https://example.test",
      {},
      {
        timeoutMs: 10,
        retries: 0,
      },
    );
    const assertion = expect(request).rejects.toMatchObject({
      name: "HttpRequestError",
      timedOut: true,
    });
    await vi.advanceTimersByTimeAsync(10);

    await assertion;
  });

  it("does not repeat a timed-out request with retryTimeouts off", async () => {
    vi.useFakeTimers();
    const transport = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("aborted", "AbortError"));
          });
        }),
    );
    setHttpTransport(transport);

    const request = fetchWithResilience(
      "https://example.test",
      {},
      { timeoutMs: 10, retries: 2, retryTimeouts: false },
    );
    const assertion = expect(request).rejects.toMatchObject({
      timedOut: true,
    });
    await vi.advanceTimersByTimeAsync(10);

    await assertion;
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it.each([
    new TypeError("fetch failed", {
      cause: Object.assign(new Error("Connect Timeout Error"), {
        code: "UND_ERR_CONNECT_TIMEOUT",
      }),
    }),
    new Error("net::ERR_CONNECTION_TIMED_OUT"),
  ])(
    "does not repeat a request the network stack timed out (%s)",
    async (error) => {
      const transport = vi.fn<typeof fetch>().mockRejectedValue(error);
      setHttpTransport(transport);

      await expect(
        fetchWithResilience(
          "https://example.test",
          {},
          { retries: 2, backoffMs: 1, retryTimeouts: false },
        ),
      ).rejects.toBe(error);
      expect(transport).toHaveBeenCalledTimes(1);
    },
  );

  it("still repeats a quick failure with retryTimeouts off", async () => {
    const transport = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(new Response("ok"));
    setHttpTransport(transport);

    const response = await fetchWithResilience(
      "https://example.test",
      {},
      { retries: 2, backoffMs: 1, retryTimeouts: false },
    );
    expect(await response.text()).toBe("ok");
    expect(transport).toHaveBeenCalledTimes(2);
  });
});

describe("host fair-use gate", () => {
  it("spaces Nominatim requests at least one second apart", async () => {
    vi.useFakeTimers();
    const starts: number[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      starts.push(Date.now());
      return new Response("[]", { status: 200 });
    });

    const url = "https://nominatim.openstreetmap.org/search?q=a";
    const requests = Promise.all([
      fetchWithResilience(url),
      fetchWithResilience(url),
      fetchWithResilience(url),
    ]);
    await vi.runAllTimersAsync();
    await requests;

    expect(starts).toHaveLength(3);
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(1_000);
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(1_000);
  });

  it("keeps at most two Overpass requests in flight", async () => {
    let inFlight = 0;
    let peak = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight--;
      return new Response("{}", { status: 200 });
    });

    await Promise.all(
      Array.from({ length: 5 }, () =>
        fetchWithResilience("https://overpass-api.de/api/interpreter", {
          method: "POST",
        }),
      ),
    );

    expect(peak).toBe(2);
  });
});

describe("Electron network transport", () => {
  it("sends every request through the installed transport", async () => {
    const netFetch = vi.fn(async () => new Response("ok", { status: 200 }));
    const nodeFetch = vi.spyOn(globalThis, "fetch");
    setHttpTransport(electronNetTransport(netFetch));

    const response = await fetchWithResilience(
      new URL("https://example.test/a?b=1"),
      { headers: { "User-Agent": "test" } },
    );

    expect(response.status).toBe(200);
    expect(nodeFetch).not.toHaveBeenCalled();
    expect(netFetch).toHaveBeenCalledTimes(1);
    const [input, init] = netFetch.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(input).toBe("https://example.test/a?b=1");
    // No session cookies, like Node's fetch; the timeout signal is kept.
    expect(init.credentials).toBe("omit");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(new Headers(init.headers).get("user-agent")).toBe("test");
  });

  it("identifies the app when the caller sets no User-Agent", async () => {
    const netFetch = vi.fn(async () => new Response("ok", { status: 200 }));
    setHttpTransport(electronNetTransport(netFetch));
    setUserAgent("DealershipRiskMapping-Desktop/9.9.9");

    await fetchWithResilience("https://example.test/");

    const [, init] = netFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get("user-agent")).toBe(
      "DealershipRiskMapping-Desktop/9.9.9",
    );
  });

  it("ends a response whose body stalls after the headers", async () => {
    const stalled = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("partial"));
        // …and never closes.
      },
    });
    setHttpTransport(async () => new Response(stalled, { status: 200 }));
    const response = await fetchWithResilience(
      "https://example.test/slow",
      {},
      { bodyIdleTimeoutMs: 20 },
    );
    await expect(response.text()).rejects.toThrow(/stalled/);
  });

  it("stops reading the body when the caller aborts after the headers", async () => {
    let cancelled = false;
    // A body that keeps sending slowly, as a large download does.
    const endless = new ReadableStream<Uint8Array>({
      async pull(controller) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        controller.enqueue(new Uint8Array(10));
      },
      cancel() {
        cancelled = true;
      },
    });
    setHttpTransport(async () => new Response(endless, { status: 200 }));
    const caller = new AbortController();
    const response = await fetchWithResilience(
      "https://example.test/large",
      { signal: caller.signal },
      { bodyIdleTimeoutMs: 60_000 },
    );
    const reading = readBodyLimited(response, 10_000_000);
    setTimeout(() => caller.abort(), 20);
    await expect(reading).rejects.toMatchObject({ name: "AbortError" });
    expect(cancelled).toBe(true);
  });

  it("closes the body of an answer it retries", async () => {
    let cancelled = false;
    const busy = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true;
      },
    });
    setHttpTransport(
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response(busy, { status: 503 }))
        .mockResolvedValueOnce(new Response("ok", { status: 200 })),
    );
    const response = await fetchWithResilience(
      "https://example.test/busy",
      {},
      { backoffMs: 0 },
    );
    expect(await response.text()).toBe("ok");
    expect(cancelled).toBe(true);
  });

  it("reads Retry-After in seconds and as a date", () => {
    expect(parseRetryAfter("5")).toBe(5_000);
    expect(parseRetryAfter(null)).toBe(0);
    expect(
      parseRetryAfter(new Date(Date.now() + 10_000).toUTCString()),
    ).toBeGreaterThan(8_000);
  });

  it("refuses non-HTTP schemes that net.fetch would otherwise read", async () => {
    const netFetch = vi.fn(async () => new Response("secret"));
    setHttpTransport(electronNetTransport(netFetch));

    for (const url of ["file:///etc/passwd", "data:text/plain,x"]) {
      await expect(
        fetchWithResilience(url, {}, { retries: 0 }),
      ).rejects.toThrow(/Unsupported URL scheme/);
    }
    expect(netFetch).not.toHaveBeenCalled();
  });

  it("falls back to Node's fetch when the transport is reset", async () => {
    const nodeFetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("ok", { status: 200 }));
    setHttpTransport(electronNetTransport(vi.fn()));
    setHttpTransport(null);

    await fetchWithResilience("https://example.test");

    expect(nodeFetch).toHaveBeenCalledTimes(1);
  });
});

describe("requests that carry a key", () => {
  it.each([
    [{ Authorization: "Bearer k" }],
    [{ "x-api-key": "k" }],
    [new Headers({ "X-Goog-Api-Key": "k" })],
    [[["authorization", "Bearer k"]] as [string, string][]],
  ])("refuse redirects so the key cannot follow one (%#)", async (headers) => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response("ok"));
    await fetchWithResilience("https://api.example.test", { headers });
    expect(fetchMock.mock.calls[0][1]?.redirect).toBe("error");
  });

  it("leave other requests and an explicit choice alone", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response("ok"));
    await fetchWithResilience("https://tiles.example.test/1/1/1");
    await fetchWithResilience("https://api.example.test", {
      headers: { Authorization: "Bearer k" },
      redirect: "manual",
    });
    expect(fetchMock.mock.calls[0][1]?.redirect).toBeUndefined();
    expect(fetchMock.mock.calls[1][1]?.redirect).toBe("manual");
  });
});

describe("readBodyLimited", () => {
  it("returns a body within the limit", async () => {
    const body = await readBodyLimited(new Response("hello"), 10);
    expect(body.toString()).toBe("hello");
    expect(await readTextLimited(new Response("hällo"), 10)).toBe("hällo");
  });

  it("refuses a declared oversize body before reading it", async () => {
    const response = new Response("x".repeat(20), {
      headers: { "content-length": "999999" },
    });
    await expect(readBodyLimited(response, 100)).rejects.toThrow(/too large/);
  });

  it("stops a body that grows past the limit while it streams", async () => {
    let pulls = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        controller.enqueue(new Uint8Array(1024));
      },
    });
    await expect(readBodyLimited(new Response(endless), 4096)).rejects.toThrow(
      /too large/,
    );
    expect(pulls).toBeLessThan(10);
  });
});
