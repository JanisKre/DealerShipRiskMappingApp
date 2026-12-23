import type {
  AnalysisJobEvent,
  AnalysisJobSummary,
  AnalysisSiteOutcome,
} from "@shared/analysis-job";
import type { IpcRequest } from "@shared/ipc-schema";
import type {
  AnalyzedDealership,
  DealershipInput,
  Session,
} from "@shared/types";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { assessRisk } from "../main/services/analysis/risk/assess";

/** The preload bridge's type (src/preload/index.d.ts declares window.api). */
type DrmApi = Window["api"];

/**
 * The bridge of the web demo. It answers from a recording of a real app on
 * the public sample portfolio (scripts/record-demo.mjs):
 *
 * - a read is answered with the recorded answer to the same call, else the
 *   recorded answer of the closest call (map views differ by a few metres);
 * - portfolios, settings, dashboards and conversations live in memory, so
 *   edits work until the page is reloaded;
 * - a changed count or a confirmed outline is scored with the app's own risk
 *   model (assessRisk), on the page;
 * - an analysis replays the recorded result of a sample site;
 * - what needs the computer or a network service (exports, backups, AI,
 *   addresses outside the sample) is refused with a short note.
 */

interface Entry {
  m: string;
  a: unknown[];
  r?: unknown;
  e?: string;
  /** A large answer, in answers/<f>; fetched when it is first asked for. */
  f?: string;
}

type Language = "en" | "de" | "fr";

const UNAVAILABLE: Record<Language, string> = {
  en: "Not available in the web demo. Install the app to use it.",
  de: "In der Web-Demo nicht verfügbar. Installiere die App, um das zu nutzen.",
  fr: "Non disponible dans la démo web. Installez l'application pour l'utiliser.",
};

const ONLY_SAMPLE: Record<Language, string> = {
  en: "The web demo analyses the ten sites of the sample portfolio only.",
  de: "Die Web-Demo analysiert nur die zehn Standorte des Beispielportfolios.",
  fr: "La démo web n'analyse que les dix sites du portefeuille d'exemple.",
};

/** Calls that act on the computer or need a service; refused in the demo. */
const REFUSED = new Set([
  "exportPortfolioFile",
  "importPortfolioFile",
  "showExportedFile",
  "exportReport",
  "exportComparison",
  "exportHailEvent",
  "exportAsIfHistory",
  "exportLocationReports",
  "exportLocationReport",
  "exportReadonlyView",
  "exportDiagnostics",
  "exportAiLog",
  "resetAllData",
  "createBackup",
  "restoreBackup",
  "clearGeocodingCache",
  "downloadUpdate",
  "installUpdate",
  "downloadModel",
  "pullOllamaModel",
  "setLlmApiKey",
  "setNatCatApiKey",
  "setWeatherApiKey",
  "setDecisionKey",
  "setSiteQuestionExample",
  "setMcpServerToken",
  "rotateGatewayToken",
  "copyGatewaySetup",
  "testLlmConnection",
  "testNatCatConnector",
  "testDecisionEngine",
  "testCustomImagery",
  "scanStockSeries",
  "llmStream",
]);

/** Calls whose answer does not matter; they succeed without effect. */
const QUIET = new Set([
  "flushDone",
  "agentCommandResult",
  "answerProxyAuth",
  "cancelLlmRequest",
  "cancelStockScan",
  "resetStockSeries",
  "setAnalysisJobParameters",
  "deleteLlmApiKey",
  "deleteNatCatApiKey",
  "writeClipboardText",
]);

const keyOf = (method: string, args: unknown[]): string =>
  `${method}|${JSON.stringify(args)}`;

/** The arguments with every number replaced, and the numbers. */
function shape(args: unknown[]): { skeleton: string; numbers: number[] } {
  const numbers: number[] = [];
  const skeleton = JSON.stringify(args, (_key, value: unknown) => {
    if (typeof value === "number") {
      numbers.push(value);
      return "#";
    }
    return value;
  });
  return { skeleton, numbers };
}

const clone = <T>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);

const metres = (
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number =>
  Math.hypot(
    (a.lat - b.lat) * 111_320,
    (a.lon - b.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180),
  );

export async function createReplayApi(options: {
  language: Language;
}): Promise<DrmApi> {
  const response = await fetch(`${import.meta.env.BASE_URL}recording.json`);
  const entries = (await response.json()) as Entry[];
  const language = options.language;

  const exact = new Map<string, Entry>();
  const byMethod = new Map<string, Array<Entry & ReturnType<typeof shape>>>();
  for (const entry of entries) {
    exact.set(keyOf(entry.m, entry.a), entry);
    const list = byMethod.get(entry.m) ?? [];
    list.push({ ...entry, ...shape(entry.a) });
    byMethod.set(entry.m, list);
  }

  const recorded = (method: string, args: unknown[]): Entry | null => {
    const hit = exact.get(keyOf(method, args));
    if (hit) return hit;
    const candidates = byMethod.get(method);
    if (!candidates?.length) return null;
    const wanted = shape(args);
    let best: (typeof candidates)[number] | null = null;
    let bestScore = Infinity;
    for (const candidate of candidates) {
      // A different shape (another id, another tab) counts far more than
      // any difference in coordinates or zoom.
      const sameShape = candidate.skeleton === wanted.skeleton;
      let score = sameShape ? 0 : 1e9;
      const n = Math.min(candidate.numbers.length, wanted.numbers.length);
      for (let i = 0; i < n; i++) {
        const a = candidate.numbers[i];
        const b = wanted.numbers[i];
        // Whole numbers are zoom levels and counts; numbers with a fraction
        // are coordinates, and the place counts far more than the zoom: a
        // site seen at another zoom must get its own imagery, not that of
        // a site 100 km away seen at the same zoom.
        const weight = Number.isInteger(a) && Number.isInteger(b) ? 1 : 1000;
        score += Math.abs(a - b) * weight;
      }
      score += Math.abs(candidate.numbers.length - wanted.numbers.length) * 1e6;
      if (score < bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
    return best;
  };

  const files = new Map<string, Promise<unknown>>();
  const answer = async (method: string, args: unknown[]): Promise<unknown> => {
    const entry = recorded(method, args);
    if (!entry) throw new Error(UNAVAILABLE[language]);
    if (entry.e !== undefined) throw new Error(entry.e);
    if (entry.f !== undefined) {
      const file = entry.f;
      if (!files.has(file)) {
        files.set(
          file,
          fetch(`${import.meta.env.BASE_URL}answers/${file}`).then((r) =>
            r.json(),
          ),
        );
      }
      return clone(await files.get(file));
    }
    return clone(entry.r);
  };

  const first = (method: string): unknown => {
    const entry = byMethod.get(method)?.find((e) => e.e === undefined);
    return entry ? clone(entry.r) : undefined;
  };

  // ── Settings ──────────────────────────────────────────────────────────
  let settings = {
    ...((first("getSettings") as Record<string, unknown>) ?? {}),
    language,
  };

  // ── Portfolios ────────────────────────────────────────────────────────
  const sessions = new Map<string, { session: Session; revision: number }>();
  for (const entry of byMethod.get("loadSession") ?? []) {
    const session = entry.r as Session | null;
    if (session && !sessions.has(session.id)) {
      sessions.set(session.id, { session: clone(session), revision: 1 });
    }
  }
  /** Analysed sample sites, by position: what an analysis returns. */
  const library: AnalyzedDealership[] = [...sessions.values()].flatMap(
    (s) => s.session.dealerships,
  );
  const listSessions = (): Array<
    Pick<Session, "id" | "name" | "updatedAt" | "snapshotOf">
  > =>
    [...sessions.values()]
      .map(({ session }) => ({
        id: session.id,
        name: session.name,
        updatedAt: session.updatedAt,
        ...(session.snapshotOf ? { snapshotOf: session.snapshotOf } : {}),
      }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  // ── Dashboards and conversations ──────────────────────────────────────
  const stores = {
    dashboards: new Map<
      string,
      { id: string; name: string; updatedAt: string }
    >(),
    conversations: new Map<
      string,
      { id: string; name: string; updatedAt: string }
    >(),
  };
  const listOf = (
    store: keyof typeof stores,
  ): Array<{ id: string; name: string; updatedAt: string }> =>
    [...stores[store].values()].map(({ id, name, updatedAt }) => ({
      id,
      name,
      updatedAt,
    }));

  // ── Pushed events ─────────────────────────────────────────────────────
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const emit = (name: string, payload: unknown): void =>
    listeners.get(name)?.forEach((listener) => listener(clone(payload)));

  // ── Analysis jobs ─────────────────────────────────────────────────────
  let job: AnalysisJobSummary | null = null;
  let pending: AnalysisSiteOutcome[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  const resultFor = (input: DealershipInput): AnalyzedDealership | null => {
    const lat = input.lat;
    const lon = input.lon;
    const match =
      library.find((site) => site.id === input.id) ??
      (lat != null && lon != null
        ? library.find((site) => metres(site, { lat, lon }) < 150)
        : undefined) ??
      library.find((site) => site.name === input.name);
    if (!match) return null;
    return {
      ...clone(match),
      id: input.id,
      name: input.name ?? match.name,
      address: input.address ?? match.address,
      ...(input.insured !== undefined ? { insured: input.insured } : {}),
    } as AnalyzedDealership;
  };

  const startJob = (
    request: IpcRequest["analysisJob:start"],
  ): AnalysisJobSummary => {
    const queue: Array<{ input: DealershipInput; reanalysis: boolean }> = [
      ...request.inputs.map((input) => ({ input, reanalysis: false })),
      ...(request.reanalyze ?? []).map((r) => ({
        input: r.input,
        reanalysis: true,
      })),
    ];
    if (job && (job.state === "running" || job.state === "cancelling")) {
      job = { ...job, total: job.total + queue.length };
    } else {
      job = {
        jobId: `demo-${Date.now()}`,
        sessionId: request.sessionId,
        state: "running",
        total: queue.length,
        done: 0,
        failed: 0,
        running: [],
        startedAt: Date.now(),
      };
    }
    const step = (): void => {
      if (!job || job.state !== "running") return;
      const next = queue.shift();
      if (!next) {
        job = { ...job, state: "done", running: [] };
        emit("onAnalysisJobEvent", { job } satisfies AnalysisJobEvent);
        return;
      }
      const result = resultFor(next.input);
      const outcome: AnalysisSiteOutcome = result
        ? {
            id: next.input.id,
            status: "done",
            result,
            ...(next.reanalysis ? { reanalysis: true as const } : {}),
          }
        : {
            id: next.input.id,
            status: "failed",
            error: ONLY_SAMPLE[language],
            ...(next.reanalysis ? { reanalysis: true as const } : {}),
          };
      pending.push(outcome);
      job = {
        ...job,
        done: job.done + 1,
        failed: job.failed + (result ? 0 : 1),
        running: queue.slice(0, 3).map((q) => q.input.id),
      };
      emit("onAnalysisJobEvent", { job, outcome } satisfies AnalysisJobEvent);
      timer = setTimeout(step, 450);
    };
    clearTimeout(timer);
    timer = setTimeout(step, 600);
    job = { ...job, running: queue.slice(0, 3).map((q) => q.input.id) };
    return job;
  };

  // ── The bridge ────────────────────────────────────────────────────────
  const handlers: Record<string, (...args: never[]) => unknown> = {
    getSettings: () => clone(settings),
    setSettings: (update: Record<string, unknown>) => {
      settings = { ...settings, ...update };
      return clone(settings);
    },
    listSessions: () => listSessions(),
    loadSession: (id: string) => clone(sessions.get(id)?.session ?? null),
    saveSession: (session: Session) => {
      const revision = (sessions.get(session.id)?.revision ?? 0) + 1;
      sessions.set(session.id, { session: clone(session), revision });
      return { ok: true, revision };
    },
    saveSessionChanges: (changes: IpcRequest["sessions:saveChanges"]) => {
      const stored = sessions.get(changes.session.id);
      if (!stored || stored.revision !== changes.baseRevision)
        return { ok: false };
      const sites = new Map(stored.session.dealerships.map((d) => [d.id, d]));
      for (const id of changes.removed) sites.delete(id);
      for (const site of changes.upserts) sites.set(site.id, clone(site));
      const dealerships = changes.order.flatMap((id) => {
        const site = sites.get(id);
        return site ? [site] : [];
      });
      const revision = stored.revision + 1;
      sessions.set(changes.session.id, {
        session: { ...clone(changes.session), dealerships } as Session,
        revision,
      });
      return { ok: true, revision };
    },
    deleteSession: (id: string) => ({ ok: sessions.delete(id) }),
    listDashboards: () => listOf("dashboards"),
    loadDashboard: (id: string) => clone(stores.dashboards.get(id) ?? null),
    saveDashboard: (dashboard: {
      id: string;
      name: string;
      updatedAt: string;
    }) => {
      stores.dashboards.set(dashboard.id, clone(dashboard));
      return { ok: true };
    },
    deleteDashboard: (id: string) => ({ ok: stores.dashboards.delete(id) }),
    listConversations: () => listOf("conversations"),
    loadConversation: (id: string) =>
      clone(stores.conversations.get(id) ?? null),
    saveConversation: (conversation: {
      id: string;
      name: string;
      updatedAt: string;
    }) => {
      stores.conversations.set(conversation.id, clone(conversation));
      return { ok: true };
    },
    deleteConversation: (id: string) => ({
      ok: stores.conversations.delete(id),
    }),
    startAnalysisJob: (request: IpcRequest["analysisJob:start"]) =>
      startJob(request),
    cancelAnalysisJob: () => {
      if (job) {
        job = { ...job, state: "cancelled", running: [] };
        emit("onAnalysisJobEvent", { job });
      }
    },
    acknowledgeAnalysisJob: (_jobId: string, ids: string[]) => {
      const done = new Set(ids);
      pending = pending.filter((o) => !done.has(o.id));
    },
    attachAnalysisJob: (sessionId: string) => ({
      job: job && job.sessionId === sessionId ? job : null,
      outcomes: job && job.sessionId === sessionId ? clone(pending) : [],
    }),
    scoreRisk: (...args: Parameters<DrmApi["scoreRisk"]>) => {
      const [, , assetValue, detection, boundary, parameters] = args;
      const [natCat, hailZone, postalCode] = [args[6], args[7], args[8]];
      return assessRisk({
        assetValue: assetValue ?? 0,
        detection,
        boundary,
        hailZone,
        parameters: parameters ?? DEFAULT_RISK_PARAMETERS,
        natCat,
        postalCode,
        // Every sample site has a hail zone, so the weather is never read.
        weather: { hailProbability: 0 },
      });
    },
    checkForUpdates: () => first("updateStatus") ?? { state: "idle" },
  };

  return new Proxy({} as DrmApi, {
    get(_target, name: string | symbol) {
      if (typeof name !== "string" || name === "then") return undefined;
      if (/^on[A-Z]/.test(name)) {
        return (listener: (payload: unknown) => void) => {
          const set = listeners.get(name) ?? new Set();
          set.add(listener);
          listeners.set(name, set);
          return () => set.delete(listener);
        };
      }
      return (...args: unknown[]) => {
        const callback = args.find((arg) => typeof arg === "function");
        if (callback) {
          // Streams (AI answers, model downloads) need the installed app:
          // the one chunk is the error every stream ends with.
          setTimeout(() =>
            (callback as (chunk: unknown) => void)({
              type: "error",
              message: UNAVAILABLE[language],
            }),
          );
          return () => {};
        }
        const handler = handlers[name];
        if (handler) {
          try {
            return Promise.resolve(handler(...(args as never[])));
          } catch (error) {
            return Promise.reject(error);
          }
        }
        if (QUIET.has(name)) return Promise.resolve(undefined);
        if (REFUSED.has(name))
          return Promise.reject(new Error(UNAVAILABLE[language]));
        // Recorded as JSON: `undefined` arguments were sent as null.
        return answer(name, JSON.parse(JSON.stringify(args)) as unknown[]);
      };
    },
  });
}
