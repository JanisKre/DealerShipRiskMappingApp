import { afterEach, describe, expect, it } from "vitest";
import { fetchWithResilience, setHttpTransport } from "../core/http.service";
import { createCircuitBreaker } from "../boundary/circuit-breaker";
import {
  currentAbortSignal,
  isAbortError,
  withAbortSignal,
} from "./job-signal";

afterEach(() => setHttpTransport(null));

describe("job signal", () => {
  it("is undefined outside a job and set inside, across awaits", async () => {
    expect(currentAbortSignal()).toBeUndefined();
    const controller = new AbortController();
    const seen = await withAbortSignal(controller.signal, async () => {
      await new Promise((r) => setTimeout(r, 0));
      return currentAbortSignal();
    });
    expect(seen).toBe(controller.signal);
  });

  it("ends a request of a cancelled job, which a caller cannot retry", async () => {
    let calls = 0;
    setHttpTransport(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          calls++;
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    const controller = new AbortController();
    const request = withAbortSignal(controller.signal, () =>
      fetchWithResilience("https://example.test/a", {}, { retries: 3 }),
    );
    setTimeout(() => controller.abort(), 5);
    const error = await request.catch((e: unknown) => e);
    expect(isAbortError(error)).toBe(true);
    expect(calls).toBe(1);
  });

  it("does not start a request once the job is cancelled", async () => {
    let calls = 0;
    setHttpTransport(async () => {
      calls++;
      return new Response("ok");
    });
    const controller = new AbortController();
    controller.abort();
    const error = await withAbortSignal(controller.signal, () =>
      fetchWithResilience("https://example.test/b"),
    ).catch((e: unknown) => e);
    expect(isAbortError(error)).toBe(true);
    expect(calls).toBe(0);
  });

  it("leaves requests outside a job alone", async () => {
    setHttpTransport(async () => new Response("ok"));
    const response = await fetchWithResilience("https://example.test/c");
    expect(await response.text()).toBe("ok");
  });

  it("does not count failures of a cancelled job against a service", async () => {
    const breaker = createCircuitBreaker({ failThreshold: 1 });
    const controller = new AbortController();
    controller.abort();
    await withAbortSignal(controller.signal, async () => {
      breaker.recordFailure("state");
    });
    expect(breaker.isOpen("state")).toBe(false);
    breaker.recordFailure("state");
    expect(breaker.isOpen("state")).toBe(true);
  });
});
