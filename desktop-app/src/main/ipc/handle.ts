import { app, BrowserWindow, ipcMain } from "electron";
import { z } from "zod";
import {
  ipcRequest,
  ipcResponse,
  type IpcRequest,
  type IpcResponse,
} from "@shared/ipc-schema";
import { withAiFeature } from "../services/ai/ai-log.service";
import { isAppRendererUrl } from "../app-protocol";

/**
 * The validated IPC wrapper every invoke handler goes through: sender check,
 * request validation with the channel's Zod schema before any service code
 * runs, and the response check. The handler modules in `./handlers/` only
 * register channels through `handle()`; streams use `isTrustedSender()`.
 */

/** Channels answered over invoke: a request and a response schema each. */
export type InvokeChannel = keyof typeof ipcRequest & keyof typeof ipcResponse;

/**
 * A handler must return the channel's response type: a service whose result
 * drifts from `ipcResponse` fails the typecheck here, not in the renderer.
 */
type Handler<K extends InvokeChannel> = (
  input: IpcRequest[K],
) => IpcResponse[K] | Promise<IpcResponse[K]>;

export type MainWindowProvider = () => BrowserWindow | null;
let mainWindowProvider: MainWindowProvider = () => null;

/** Set once by `registerIpcHandlers`, before any handler is registered. */
export function setMainWindowProvider(provider: MainWindowProvider): void {
  mainWindowProvider = provider;
}

/** The app's main window, if it is open. */
export function mainWindow(): BrowserWindow | null {
  return mainWindowProvider();
}

/**
 * A message counts only from the main window's top frame while it shows
 * the app's own page: not from an embedded frame, and not after the
 * window was somehow navigated elsewhere.
 */
export function isTrustedSender(event: {
  sender: Electron.WebContents;
  senderFrame: Electron.WebFrameMain | null;
}): boolean {
  if (BrowserWindow.fromWebContents(event.sender) !== mainWindowProvider())
    return false;
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) return false;
  const devUrl = app.isPackaged
    ? undefined
    : process.env["ELECTRON_RENDERER_URL"];
  return isAppRendererUrl(frame.url, devUrl);
}

/**
 * The request schemas typed per channel. Checked key by key here, so a
 * generic handler gets its parsed input without a cast.
 */
const requestSchemas: { [K in InvokeChannel]: z.ZodType<IpcRequest[K]> } =
  ipcRequest;

/**
 * Checks a handler's result against the channel's response schema and logs
 * a structured error on a mismatch. It never throws and never changes the
 * result: a response that drifted from its schema is a bug to fix, not a
 * reason to fail the user's action. The handler types already enforce the
 * shape at compile time; this catches what types cannot (a service that
 * casts, `NaN` where a finite number is required, a string too long).
 */
export function checkIpcResponse(
  channel: InvokeChannel,
  result: unknown,
): boolean {
  const checked = ipcResponse[channel].safeParse(result);
  if (checked.success) return true;
  console.error("IPC response does not match its schema", {
    event: "ipc-response-mismatch",
    channel,
    issues: checked.error.issues.slice(0, 10).map((issue) => ({
      path: issue.path.map(String).join("."),
      code: issue.code,
      message: issue.message,
    })),
  });
  return false;
}

/**
 * Response checks run in development builds and in tests, not in a
 * packaged build: they would parse every response a second time (whole
 * portfolios, detection boxes) for a check that only logs, and the types
 * already hold the shape. Tests and daily development surface a drift.
 */
function shouldCheckResponses(): boolean {
  return !app.isPackaged;
}

export function handle<K extends InvokeChannel>(
  channel: K,
  fn: Handler<K>,
): void {
  const schema = requestSchemas[channel];
  ipcMain.handle(channel, async (event, rawInput) => {
    if (!isTrustedSender(event)) throw new Error("Rejected IPC sender");
    const parsed = schema.parse(rawInput);
    // AI requests made while handling this call are filed under the channel.
    const result = await withAiFeature(channel, () => fn(parsed));
    if (shouldCheckResponses()) checkIpcResponse(channel, result);
    return result;
  });
}
