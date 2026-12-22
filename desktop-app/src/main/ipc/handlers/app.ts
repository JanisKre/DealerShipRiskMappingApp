import { join } from "path";
import { app, BrowserWindow, dialog, session } from "electron";
import { IPC } from "@shared/ipc-channels";
import { rendererFlushed } from "../../close-flush";
import { closeDb } from "../../db/database";
import {
  createBackup,
  requestRestore,
} from "../../services/core/backup.service";
import { scheduleDataReset } from "../../services/core/data-reset.service";
import {
  checkDealerDirectoryUpdate,
  dealerDirectoryStatus,
} from "../../services/search/dealer-directory.service";
import {
  installedModel,
  isModelAvailable,
  modelsDir,
} from "../../services/imagery/detection.service";
import { MODEL_RELEASE } from "@shared/model-release";
import { exportDiagnostics } from "../../services/core/diagnostics.service";
import { rememberExport } from "../../services/io/exported-files";
import { clearGeocodingCache } from "../../services/search/geocoding.service";
import {
  importCustomModel,
  MODEL_DOWNLOAD_URL,
  MODEL_INSTALL_FILENAME,
} from "../../services/imagery/model.service";
import { getPolicyStatus } from "../../services/core/policy.service";
import { getSettings } from "../../services/core/settings.service";
import {
  checkForUpdates,
  downloadUpdate,
  getUpdateStatus,
  installUpdate,
} from "../../services/core/update.service";
import { handle, mainWindow } from "../handle";

/**
 * The app itself: detection model status, dealer directory, updates, the
 * close flush, diagnostics, data reset, policy, backup and caches.
 */
export function registerAppHandlers(): void {
  handle(IPC.modelStatus, () => ({
    available: isModelAvailable(),
    installDir: join(modelsDir(), MODEL_INSTALL_FILENAME),
    downloadConfigured: MODEL_DOWNLOAD_URL.length > 0,
    active: installedModel(),
    recommended: { name: MODEL_RELEASE.label, version: MODEL_RELEASE.version },
  }));
  // The window never names a path: the main process asks for the file in a
  // native dialog and checks it before anything is copied.
  handle(IPC.modelImport, async () => {
    const window = mainWindow();
    const options: Electron.OpenDialogOptions = {
      properties: ["openFile"],
      filters: [{ name: "ONNX", extensions: ["onnx"] }],
    };
    const picked = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    const path = picked.filePaths[0];
    if (picked.canceled || !path) return { ok: false, reason: "canceled" };
    return importCustomModel(path);
  });

  handle(IPC.dealerDirectoryStatus, () => dealerDirectoryStatus());
  handle(IPC.dealerDirectoryUpdate, () => checkDealerDirectoryUpdate());

  handle(IPC.updateStatus, () => getUpdateStatus());
  handle(IPC.updateCheck, () => checkForUpdates());
  handle(IPC.appFlushDone, () => {
    rendererFlushed();
    return { ok: true };
  });
  handle(IPC.updateDownload, () => downloadUpdate());
  handle(IPC.updateInstall, () => ({ ok: installUpdate() }));

  handle(IPC.diagnosticsExport, async () => ({
    path: await exportDiagnostics(mainWindow()),
  }));
  handle(IPC.dataResetAll, async () => {
    // The window is untrusted: the main process asks once more itself, in
    // a native dialog the page cannot click or fake.
    if (!(await confirmDataReset(mainWindow()))) return { ok: false };
    // The files go on the next start, before anything opens them (see
    // data-reset.service.ts); Chromium's own storage is cleared right away.
    scheduleDataReset(app.getPath("userData"));
    await session.defaultSession.clearStorageData();
    await session.defaultSession.clearCache();
    console.warn("Deleting all local data on restart, as requested.");
    setTimeout(() => {
      closeDb();
      app.relaunch();
      app.exit(0);
    }, 200);
    return { ok: true };
  });

  handle(IPC.policyGet, () => getPolicyStatus());
  handle(IPC.backupCreate, async () => ({
    path: rememberExport(await createBackup(mainWindow())),
  }));
  // The main process asks once more in a native dialog (backup.service.ts).
  handle(IPC.backupRestore, () => requestRestore(mainWindow()));
  handle(IPC.geocodingCacheClear, () => ({ removed: clearGeocodingCache() }));
}

const DATA_RESET_TEXT = {
  de: {
    message: "Alle lokalen Daten löschen?",
    detail:
      "Portfolios, Chats, Dashboards, Einstellungen, gespeicherte API-Schlüssel, Caches und Protokolle werden gelöscht, die App startet neu. Das lässt sich nicht rückgängig machen.",
    buttons: ["Abbrechen", "Alles löschen"],
  },
  en: {
    message: "Delete all local data?",
    detail:
      "Portfolios, chats, dashboards, settings, saved API keys, caches and logs are deleted and the app restarts. This cannot be undone.",
    buttons: ["Cancel", "Delete everything"],
  },
  fr: {
    message: "Supprimer toutes les données locales ?",
    detail:
      "Les portefeuilles, conversations, tableaux de bord, paramètres, clés API enregistrées, caches et journaux sont supprimés et l’application redémarre. Action irréversible.",
    buttons: ["Annuler", "Tout supprimer"],
  },
} as const;

/** Native confirmation of "delete all data"; Cancel is the default. */
async function confirmDataReset(win: BrowserWindow | null): Promise<boolean> {
  let language: keyof typeof DATA_RESET_TEXT = "en";
  try {
    const chosen = getSettings().language;
    if (chosen === "de" || chosen === "fr") language = chosen;
  } catch {
    // Unreadable settings: ask in English.
  }
  const text = DATA_RESET_TEXT[language];
  const options = {
    type: "warning" as const,
    message: text.message,
    detail: text.detail,
    buttons: [...text.buttons],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const { response } = win
    ? await dialog.showMessageBox(win, options)
    : await dialog.showMessageBox(options);
  return response === 1;
}
