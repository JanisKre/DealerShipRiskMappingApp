import type { Session } from "electron";

/**
 * The window gets no browser permission. Electron grants every one unless
 * it is told otherwise, and asks two ways: a request (camera, location)
 * goes to the request handler, a mere check (`navigator.permissions`,
 * device names, the installed fonts) only to the check handler.
 *
 * The app needs none: copying goes through the main process
 * (`writeClipboardText`), and copy and paste in text fields are menu roles.
 */
export function denyWindowPermissions(
  session: Pick<
    Session,
    "setPermissionRequestHandler" | "setPermissionCheckHandler"
  >,
): void {
  session.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  session.setPermissionCheckHandler(() => false);
}
