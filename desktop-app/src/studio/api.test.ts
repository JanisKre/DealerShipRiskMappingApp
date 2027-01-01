// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Api from "./api";

/** The module reads its token when it loads, so every test loads it anew. */
async function load(token?: string): Promise<typeof Api> {
  document.head.innerHTML = token
    ? `<meta name="studio-token" content="${token}">`
    : "";
  vi.resetModules();
  return import("./api");
}

const reply = (body: unknown, status = 200): Response =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
  });

const fetched = vi.fn<typeof fetch>();
beforeEach(() => {
  fetched.mockReset().mockImplementation(async () => reply({ ok: true }));
  vi.stubGlobal("fetch", fetched);
});
afterEach(() => vi.unstubAllGlobals());

describe("requests", () => {
  it("read without the token and write with it", async () => {
    const { api } = await load("geheim");
    await api.status();
    expect(fetched).toHaveBeenLastCalledWith("/api/status", undefined);
    await api.saveTile("audit", "NW-a b__0_0", [], true);
    expect(fetched).toHaveBeenLastCalledWith(
      "/api/label/tile/NW-a%20b__0_0?mode=audit",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Studio-Token": "geheim",
        },
        body: '{"boxes":[],"done":true}',
      },
    );
  });

  it("go to the paths studio.py serves", async () => {
    const { api } = await load();
    const calls: [() => Promise<unknown>, string][] = [
      [() => api.job(), "/api/job"],
      [() => api.run("fetch"), "/api/run"],
      [() => api.stop(), "/api/stop"],
      [() => api.queue("label"), "/api/label/queue?mode=label"],
      [() => api.tile("label", "x/y"), "/api/label/tile/x%2Fy?mode=label"],
      [() => api.questions("audit"), "/api/label/questions?mode=audit"],
      [
        () => api.questions("audit", true),
        "/api/label/questions?mode=audit&skipped=1",
      ],
      [() => api.saveAnswers("label", []), "/api/label/answers?mode=label"],
      [() => api.finishAnswered(), "/api/label/finish-answered?mode=audit"],
      [() => api.check(), "/api/check"],
      [() => api.approveRules(), "/api/check/rules"],
      [() => api.sitePass("a", "blind"), "/api/check/site/a?pass=blind"],
      [
        () =>
          api.saveSitePass(
            "a",
            "repeat",
            { points: [], sections: [], done: false },
            "s&1",
          ),
        "/api/check/site/a?pass=repeat&set=s%261",
      ],
      [() => api.checkQuestions(), "/api/check/questions"],
      [() => api.checkQuestions("s"), "/api/check/questions?set=s"],
      [() => api.answerCheck("a", "1", "no"), "/api/check/answer"],
      [() => api.answerCheck("a", "1", null, "s"), "/api/check/answer?set=s"],
      [() => api.uploadDealers("ID"), "/api/sites/upload"],
      [() => api.pinRelease("export"), "/api/release/pin"],
    ];
    for (const [call, path] of calls) {
      await call();
      expect(fetched.mock.lastCall![0]).toBe(path);
    }
    expect(api.imageUrl("a b")).toBe("/api/label/img/a%20b");
    expect(api.imageUrl("a", "s")).toBe("/api/check/img/a?set=s");
  });

  it("turn a refusal into an error with its stable code", async () => {
    const { api } = await load();
    fetched.mockResolvedValue(
      reply({ error: "Läuft", code: "job_running", params: { n: 1 } }, 409),
    );
    await expect(api.run("fetch")).rejects.toMatchObject({
      name: "ApiError",
      message: "Läuft",
      code: "job_running",
      status: 409,
      params: { n: 1 },
    });
    fetched.mockResolvedValue(reply("<html>", 502));
    await expect(api.status()).rejects.toMatchObject({
      message: "HTTP 502",
      code: "http",
      params: {},
    });
  });

  it("call an unreachable studio offline", async () => {
    const { api } = await load();
    fetched.mockRejectedValue(new TypeError("fetch failed"));
    await expect(api.job()).rejects.toMatchObject({
      code: "offline",
      status: 0,
    });
  });
});

describe("runColor", () => {
  it("never recolours a round when a run is added", async () => {
    const { runColor } = await load();
    expect(runColor("round-01")).toBe("var(--run-1)");
    expect(runColor("round-02", ["a", "b", "c"])).toBe("var(--run-2)");
    expect(runColor("round-09")).toBe("var(--run-1)");
    expect(runColor("b", ["b", "round-01", "a"])).toBe("var(--run-7)");
    expect(runColor("a", ["b", "round-01", "a"])).toBe("var(--run-8)");
  });
});
