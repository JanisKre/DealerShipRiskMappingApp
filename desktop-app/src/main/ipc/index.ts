import { IPC } from "@shared/ipc-channels";
import { AnalysisJobEventSchema } from "@shared/analysis-job";
import { analysisJobs } from "../services/analysis/analysis-jobs";
import { scoreSites } from "../services/analysis/recompute.service";
import { answerProxyAuth } from "../services/core/proxy-auth.service";
import { handle, mainWindow, setMainWindowProvider } from "./handle";
import type { MainWindowProvider } from "./handle";
import { registerAiHandlers } from "./handlers/ai";
import { registerAppHandlers } from "./handlers/app";
import { registerFileHandlers } from "./handlers/files";
import { registerHailHandlers } from "./handlers/hail";
import { registerImageryHandlers } from "./handlers/imagery";
import { registerSettingsHandlers } from "./handlers/settings";
import { registerSiteHandlers } from "./handlers/sites";
import { registerStockSeriesHandlers } from "./handlers/stock-series";
import { registerStorageHandlers } from "./handlers/storage";
import { registerStreamHandlers } from "./handlers/streams";

export { checkIpcResponse } from "./handle";

/**
 * Registers all IPC handlers. Each handler validates its input at the
 * boundary with the associated Zod schema before service code runs.
 *
 * The validating wrapper (`handle`), the sender check and the response
 * check live in `./handle.ts`; the channels are registered per domain in
 * `./handlers/`. A new channel goes into the module of its domain, through
 * `handle()`.
 */
export function registerIpcHandlers(getMainWindow: MainWindowProvider): void {
  setMainWindowProvider(getMainWindow);
  registerSiteHandlers();
  registerStockSeriesHandlers();
  registerHailHandlers();
  registerAnalysisJobHandlers();
  registerStorageHandlers();
  registerFileHandlers();
  registerImageryHandlers();
  registerSettingsHandlers();
  registerAppHandlers();
  registerAiHandlers();
  // The user's answer to a proxy credential prompt; an unknown or late id
  // answers nothing (services/core/proxy-auth.service.ts).
  handle(IPC.proxyAuthAnswer, ({ id, answer }) => ({
    ok: answerProxyAuth(id, answer),
  }));
  registerStreamHandlers();
}

/** Batch scoring and the background analysis job. */
function registerAnalysisJobHandlers(): void {
  handle(IPC.scoreSites, async ({ sites, parameters }) => ({
    results: await scoreSites(sites, parameters),
  }));
  // Batch analysis job: its events go to the window, checked against the
  // push schema (a result that does not fit fails its site in the queue).
  analysisJobs.onEvent((event) => {
    const window = mainWindow();
    if (!window || window.webContents.isDestroyed()) return;
    const checked = AnalysisJobEventSchema.safeParse(event);
    if (!checked.success) {
      console.error("Analysis job event does not match its schema");
      return;
    }
    window.webContents.send(IPC.analysisJobEvent, checked.data);
  });
  handle(IPC.analysisJobStart, (request) => analysisJobs.start(request));
  handle(IPC.analysisJobCancel, ({ jobId }) => analysisJobs.cancel(jobId));
  handle(IPC.analysisJobParameters, ({ jobId, parameters }) =>
    analysisJobs.setParameters(jobId, parameters),
  );
  handle(IPC.analysisJobAck, ({ jobId, ids }) =>
    analysisJobs.acknowledge(jobId, ids),
  );
  handle(IPC.analysisJobAttach, ({ sessionId }) =>
    analysisJobs.attach(sessionId),
  );
}
