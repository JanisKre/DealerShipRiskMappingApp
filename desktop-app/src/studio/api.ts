import type { TileBox, TileData } from "./editor/boxes";
import type { Pt } from "./editor/geometry";
import type { Answer, Question } from "./editor/quick";
import type { Layout, PassName, SitePoint } from "./editor/site";

/** Types of training/studio.py's JSON API. */

export interface Threshold {
  conf: number;
  mae: number;
  bias: number;
  within10: number;
}

export interface Evaluation {
  file: string;
  pipeline: "app-inferWindow" | "ultralytics";
  run?: string | null;
  weights?: string;
  date?: string;
  map50?: number | null;
  thresholds: Threshold[];
}

export interface Run {
  name: string;
  model: string;
  epochs: number;
  lastEpoch: number;
  best: { epoch: number; map50: number } | null;
  state: "running" | "finished" | "interrupted" | "empty";
  hasBest: boolean;
  hasLast: boolean;
  curve: [number, number][];
  modified: string;
}

export interface ModelFiles {
  sha256: string;
  manifestSha256: string | null;
  version: string | null;
  defaultConfidence: number | null;
  trainingData: string[];
  manifestMatches: boolean;
  modified: string;
  weights?: string | null;
}

export interface Round {
  run: string;
  base: string;
  epochs: number;
  pseudo: boolean;
  started: string;
  ended?: string;
  finishedSites: number;
  checkedTiles: number;
  /** Outcome of the round's job; "done" for rounds recorded before outcomes were kept. */
  state: "running" | "done" | "failed" | "stopped" | "lost" | "unknown";
  /** Stage the round stopped in (failed, stopped or lost). */
  failedStage?: string | null;
  failedStageKey?: string | null;
  /** Keys of the measuring and export steps that failed without stopping the round. */
  failedStages?: string[];
  appBest: Threshold | null;
}

export interface Job {
  id: string;
  step: string;
  /** German title (log, older jobs); the page shows `titleKey` translated. */
  title: string;
  titleKey?: string;
  titleParams?: Record<string, unknown>;
  run: string | null;
  status: "running" | "done" | "failed" | "stopped" | "lost";
  started: string;
  ended?: string;
  stage: number;
  /** `key` is stable (studio.py STAGES); `name` is the German text. */
  stages: { key?: string; name: string }[];
  locked?: boolean;
  /** Keys of the steps that failed (or were skipped) without stopping the job. */
  failedStages?: string[];
  log: string[];
  /** A lost job whose commands still run without their driver (Abbrechen stops them). */
  orphans?: boolean;
  /** Why a failed or lost job ended: the stage and a one-line reason. */
  error?: {
    code: string;
    stage: string | null;
    stageKey?: string | null;
    message: string;
  };
}

export interface ReviewSummary {
  tiles: number;
  doneTiles: number;
  questions: number;
  sites: number;
  openSites: number;
  weights: string | null;
}

export interface Status {
  generated: string;
  sites: {
    sites: number;
    finished: number;
    tiles: number;
    checkedTiles: number;
    perState: Record<string, { sites: number; finished: number }>;
  };
  review: ReviewSummary;
  audit: ReviewSummary;
  dataset: {
    trainTiles: number;
    valTiles: number;
    trainSites: number;
    valSites: number;
    degraded: number;
    pseudoSites: number;
    built: string | null;
  };
  runs: Run[];
  evals: Evaluation[];
  rounds: Round[];
  models: {
    installed: ModelFiles | null;
    export: ModelFiles | null;
    backups: string[];
    /** Error code why installing into the app is refused (sandbox), or null. */
    installBlocked: string | null;
    release: {
      tag: string | null;
      onnxSha256: string | null;
      manifestSha256: string | null;
      file: string;
      repository: string | null;
      /** Error code why pinning a release is refused (sandbox), or null. */
      blocked: string | null;
    };
  };
  job: Job | null;
  weights: string[];
  baseModels: string[];
  claude: { sheets: number; answers: number };
  appDb: boolean;
  /** Error code why reading the app's corrections is refused, or null. */
  harvestBlocked: string | null;
  /** Set when TRAINING_DATA_DIR points the studio at a sandbox folder. */
  sandbox: { data: string; appModels: string | null } | null;
  /** Fewest finished sites a round accepts (make_dataset.py's minimum). */
  minRoundSites: number;
  /** Sites whose tiles are all finished (what a round trains on). */
  finishedSites: number;
  /** Whole sites or questions about them wait for the owner ("Aufgaben"). */
  tasksOpen: boolean;
  /** An uploaded dealer list (data/dealers.csv) exists. */
  dealersCsv: boolean;
  /** Start weights the studio can download (yolo11s-obb.pt). */
  defaultBase: string;
}

export type LabelMode = "label" | "audit";

export interface QueueSite {
  site: string;
  state: string;
  tiles: { stem: string; done: boolean; questions: number }[];
  done: number;
  questions: number;
  /** A test or validation site: answered tile by tile, never in the quick check. */
  heldOut: boolean;
}

export interface Queue {
  mode: LabelMode;
  sites: QueueSite[];
  skipped: string[];
  locked: boolean;
}

/** What a tile save returns: the tile's state as the server stored it. */
export interface SaveResult {
  ok: true;
  done: boolean;
  questions: number;
}

/** Every open question with the boxes of its tile (the quick check). */
export interface QuickQuestions {
  mode: LabelMode;
  questions: Question[];
  /** Vehicles already accepted on the tiles with a question. */
  boxes: Record<string, Pt[][]>;
  /** Open questions of test and validation sites, left out here. */
  heldOut: number;
  /** Questions a measured rule leaves out; asked on request. */
  left: number;
}

export interface PassSummary {
  done: boolean;
  /** Sections looked at, of those the pass needs. */
  sections: number;
  of: number;
  points: number;
}

/** Sites clicked with nothing drawn in (training/site_tasks.py). */
export type SiteSet =
  | { name: string; title: string; error: string }
  | {
      name: string;
      title: string;
      error?: undefined;
      /** The clicks were used: nothing changes any more. */
      closed: boolean;
      /** So many sites from the top of the list are enough. */
      minSites: number;
      /** They are clicked: the second look may start. */
      enough: boolean;
      /** The second look has started, or the clicks were used. */
      blindClosed: boolean;
      blind: ({ site: string } & PassSummary)[];
      /** Sections looked at a second time, at the end. */
      repeat: ({ site: string } & PassSummary)[];
      /** Disputed places after the model ran on the set; none before. */
      review: { open: number; total: number };
    };

interface TaskExtras {
  /** Open questions about train sites, and tiles with all of them answered. */
  train: { open: number; answered: number };
  sets: SiteSet[];
}

/** Everything to do by hand (training/site_check.py `overview`, and the other tasks). */
export type CheckOverview = TaskExtras &
  (
    | { ready: false; sites: number }
    | {
        ready: true;
        rulesApproved: boolean;
        control: {
          /** `confirm`: the control's extra clicks need an answer first. */
          state: "open" | "confirm" | "enough" | "blindAll";
          /** Vehicles only the control found, and how many of them the search found. */
          gaps?: number;
          found?: number;
          share?: number | null;
        };
        /** In the order to work through them. */
        sites: CheckSite[];
        questions: { total: number; open: number };
      }
  );

export interface CheckSite {
  site: string;
  needs: ("blind" | "search")[];
  blind: PassSummary;
  search: PassSummary;
  /** Open questions, null while a pass is missing. */
  questions: number | null;
  applied: boolean;
}

/** One pass over a site; the control gets no `masks`. */
export interface SiteView {
  site: string;
  pass: PassName;
  layout: Layout;
  /** The sections to look at. */
  need: number[];
  tiles: string[];
  points: SitePoint[];
  sections: number[];
  done: boolean;
  readOnly: boolean;
  masks?: Pt[][];
}

export type CheckAnswer = "vehicle" | "no" | "unsure";

export interface CheckQuestion {
  site: string;
  id: string;
  kind:
    | "blind"
    | "disputed"
    | "missing"
    | "seam"
    | "duplicate"
    | "label"
    | "edge"
    | "unseen"
    | "review";
  corners: Pt[];
  /** The control's click, when the question is about one. */
  point?: Pt;
  /** The label this one may belong to (`seam`, `duplicate`). */
  other?: Pt[];
  answer: CheckAnswer | null;
}

export interface CheckQuestions {
  questions: CheckQuestion[];
  /** Labelled vehicles per site. */
  vehicles: Record<string, Pt[][]>;
}

/**
 * A refused or failed request. `code` is stable (studio.py MESSAGES, plus
 * "offline" when the studio cannot be reached and "http" for anything else),
 * so the page can react to it and show it in its own words.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly params: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const TOKEN =
  document.querySelector<HTMLMetaElement>('meta[name="studio-token"]')
    ?.content ?? "";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError("Studio unreachable", "offline", 0);
  }
  const data = (await res.json().catch(() => null)) as {
    error?: string;
    code?: string;
    params?: Record<string, unknown>;
  } | null;
  if (!res.ok)
    throw new ApiError(
      data?.error ?? `HTTP ${res.status}`,
      data?.code ?? "http",
      res.status,
      data?.params ?? {},
    );
  return data as T;
}

const get = <T>(path: string): Promise<T> => request<T>(path);

const post = <T>(path: string, body: unknown): Promise<T> =>
  request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Studio-Token": TOKEN },
    body: JSON.stringify(body),
  });

const passUrl = (site: string, pass: PassName, set?: string): string =>
  `/api/check/site/${encodeURIComponent(site)}?pass=${pass}${set ? `&set=${encodeURIComponent(set)}` : ""}`;

/** Asks the browser for images it will need next. */
export const preload = (urls: string[]): void => {
  for (const url of urls) new Image().src = url;
};

export const api = {
  status: () => get<Status>("/api/status"),
  job: () => get<{ job: Job | null }>("/api/job"),
  run: (step: string, options: Record<string, unknown> = {}) =>
    post<{ job: Job }>("/api/run", { step, options }),
  stop: () => post<{ ok: true }>("/api/stop", {}),
  queue: (mode: LabelMode) => get<Queue>(`/api/label/queue?mode=${mode}`),
  tile: (mode: LabelMode, stem: string) =>
    get<TileData>(`/api/label/tile/${encodeURIComponent(stem)}?mode=${mode}`),
  saveTile: (mode: LabelMode, stem: string, boxes: TileBox[], done: boolean) =>
    post<SaveResult>(
      `/api/label/tile/${encodeURIComponent(stem)}?mode=${mode}`,
      { boxes, done },
    ),
  questions: (mode: LabelMode, skipped = false) =>
    get<QuickQuestions>(
      `/api/label/questions?mode=${mode}${skipped ? "&skipped=1" : ""}`,
    ),
  saveAnswers: (mode: LabelMode, answers: Answer[]) =>
    post<{
      ok: true;
      saved: number;
      /** Answers not written: the box changed or was decided elsewhere. */
      stale: number;
      tiles: Record<string, { done: boolean; questions: number }>;
    }>(`/api/label/answers?mode=${mode}`, { answers }),
  finishAnswered: () =>
    post<{ ok: true; finished: number }>(
      "/api/label/finish-answered?mode=audit",
      {},
    ),
  check: () => get<CheckOverview>("/api/check"),
  approveRules: () => post<{ ok: true }>("/api/check/rules", {}),
  sitePass: (site: string, pass: PassName, set?: string) =>
    get<SiteView>(passUrl(site, pass, set)),
  saveSitePass: (
    site: string,
    pass: PassName,
    body: { points: SitePoint[]; sections: number[]; done: boolean },
    set?: string,
  ) =>
    post<{ ok: true; points: number; done: boolean }>(
      passUrl(site, pass, set),
      body,
    ),
  checkQuestions: (set?: string) =>
    get<CheckQuestions>(
      `/api/check/questions${set ? `?set=${encodeURIComponent(set)}` : ""}`,
    ),
  answerCheck: (
    site: string,
    id: string,
    answer: CheckAnswer | null,
    set?: string,
  ) =>
    post<{ ok: true }>(
      `/api/check/answer${set ? `?set=${encodeURIComponent(set)}` : ""}`,
      { site, id, answer },
    ),
  uploadDealers: (csv: string) =>
    post<{ rows: number }>("/api/sites/upload", { csv }),
  /** A tile; those of a set come from its own folder. */
  imageUrl: (stem: string, set?: string) =>
    set
      ? `/api/check/img/${encodeURIComponent(stem)}?set=${encodeURIComponent(set)}`
      : `/api/label/img/${encodeURIComponent(stem)}`,
  pinRelease: (source: "export" | "installed") =>
    post<{ tag: string; commands: string[] }>("/api/release/pin", { source }),
};

const RUN_COLORS = 8;
/**
 * Colour of a run, fixed so that adding a run never recolours a round:
 * round-NN take the palette in order (round-01 the first colour), other runs
 * take it from the end, in name order among themselves.
 */
export function runColor(name: string, all: string[] = []): string {
  const round = /^round-(\d+)$/.exec(name);
  let i: number;
  if (round) i = Number(round[1]) - 1;
  else {
    const others = all.filter((n) => !/^round-\d+$/.test(n)).sort();
    i = RUN_COLORS - 1 - Math.max(0, others.indexOf(name));
  }
  return `var(--run-${(((i % RUN_COLORS) + RUN_COLORS) % RUN_COLORS) + 1})`;
}
