import { net } from "electron";
import {
  electronNetTransport,
  holdHeaderTimeouts,
  setHttpTransport,
} from "../services/core/http.service";
import { withProxySignIn } from "../services/core/proxy-signin.service";
import {
  extractGermanDealers,
  type ExtractProgress,
  type ExtractResult,
} from "../services/search/dealer-directory/overture-dealers";

/**
 * Overture dealer extraction in an Electron utilityProcess: zstd-decompressing
 * a few hundred MB of GeoParquet in pure JS would otherwise block the main
 * process (and with it every IPC call) for minutes.
 *
 *   → { type: 'start' }
 *   → { type: 'proxy-prompt', open }  (a proxy credential prompt is open)
 *   ← { type: 'progress', progress } | { type: 'result', result } | { type: 'error', error }
 *
 * The parent kills the process to cancel.
 */
type WorkerMessage =
  | { type: "progress"; progress: ExtractProgress }
  | { type: "result"; result: ExtractResult }
  | { type: "error"; error: string };

// Same network stack as the main process: system proxy, OS certificates.
// Forked with `respondToAuthRequestsFromMainProcess`: a proxy's password
// challenge is answered by the main process (its prompt). A 407 that still
// arrives here was refused there (cancelled, not answered, policy) and ends
// the request with a `ProxyAuthError` instead of an HTTP status.
setHttpTransport(
  withProxySignIn(
    electronNetTransport((input, init) => net.fetch(input, init)),
    async () => "refused",
  ),
);

const port = process.parentPort;

function post(message: WorkerMessage): void {
  port.postMessage(message);
}

/** Ends the time-out hold while the main process's prompt is open. */
let releasePromptHold: (() => void) | null = null;

port.on("message", (event: { data: unknown }) => {
  const data = event.data as { type?: unknown; open?: unknown } | null;
  if (data?.type === "proxy-prompt") {
    // Requests waiting on the user must not time out and retry meanwhile.
    if (data.open === true) releasePromptHold ??= holdHeaderTimeouts();
    else {
      releasePromptHold?.();
      releasePromptHold = null;
    }
    return;
  }
  if (data?.type !== "start") return;
  extractGermanDealers({
    onProgress: (progress) => post({ type: "progress", progress }),
  })
    .then((result) => post({ type: "result", result }))
    .catch((err: unknown) =>
      post({
        type: "error",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
});
