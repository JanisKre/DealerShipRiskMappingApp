// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import type { UpdateStatus } from "@shared/ipc-schema";
import {
  click,
  deferred,
  expectToast,
  renderCard,
  settle,
  subscription,
  toasts,
  unfold,
  type DrmApi,
} from "@renderer/test/settingsFixtures";
import { AppSupportCard } from "./AppSupportCard";

beforeEach(() => {
  vi.stubGlobal("__APP_VERSION__", "1.0.0");
  unfold("settings.support");
});

const STATUS: UpdateStatus = {
  state: "idle",
  currentVersion: "1.0.0",
  latestVersion: "1.1.0",
  canAutoInstall: true,
};

async function show(
  status: Partial<UpdateStatus> = {},
  api: Partial<DrmApi> = {},
): Promise<
  ReturnType<typeof renderCard> & {
    emit: (next: Partial<UpdateStatus>) => Promise<void>;
  }
> {
  const updates = subscription<UpdateStatus>();
  const view = renderCard(
    ({ settings, onUpdate }) => (
      <AppSupportCard settings={settings} onUpdateSettings={onUpdate} />
    ),
    {
      api: {
        updateStatus: async () => ({ ...STATUS, ...status }),
        onUpdateStatus: updates.method,
        ...api,
      },
    },
  );
  await settle();
  return { ...view, emit: (next) => updates.emit({ ...STATUS, ...next }) };
}
const disabled = (name: string): boolean =>
  screen.getByRole<HTMLButtonElement>("button", { name }).disabled;

describe("looking for updates", () => {
  it("reports every step while it happens", async () => {
    const { api, emit } = await show(
      {},
      { checkForUpdates: async () => STATUS },
    );
    const text = (): string => screen.getByRole("status").textContent ?? "";
    expect(text()).toBe("Noch nicht geprüft.");
    click("button", "Jetzt prüfen");
    expect(api.checkForUpdates).toHaveBeenCalledTimes(1);

    await emit({ state: "checking" });
    expect(text()).toBe("Suche nach Updates…");
    expect(disabled("Jetzt prüfen")).toBe(true);
    await emit({ state: "up-to-date", checkedAt: "2026-03-02T09:00:00.000Z" });
    expect(text()).toMatch(/^Die App ist aktuell \(geprüft .*2026/);
    await emit({ state: "available" });
    expect(text()).toBe(
      "Version 1.1.0 ist verfügbar und kann direkt installiert werden.",
    );
    await emit({ state: "downloading", progress: 0.42 });
    expect(text()).toMatch(/^Update wird heruntergeladen… 42\s%$/);
    expect(
      screen.getByRole("progressbar", {
        name: "Download-Fortschritt des Updates",
      }),
    ).toBeTruthy();
    await emit({ state: "ready" });
    expect(text()).toMatch(/wird beim Neustart installiert$/);
  });

  it("names a failure and links to the release page", async () => {
    await show({
      state: "error",
      message: "no route",
      releaseUrl: "https://example.com/release",
    });
    expect(
      screen.getByText("Update-Prüfung fehlgeschlagen: no route"),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Download-Seite öffnen" })
        .getAttribute("href"),
    ).toBe("https://example.com/release");
  });

  it("says when a release still waits for its signature", async () => {
    await show({ state: "error", problem: "not-signed-yet" });
    expect(screen.getByRole("status").textContent).toMatch(
      /^Eine neue Version ist veröffentlicht, aber noch nicht freigegeben/,
    );
  });

  it("is off in a development version", async () => {
    await show({ state: "unsupported" });
    expect(screen.getByText(/^Entwicklungsversion/)).toBeTruthy();
    expect(disabled("Jetzt prüfen")).toBe(true);
    expect(
      screen.getByRole("switch", { name: "Automatisch nach Updates suchen" }),
    ).toHaveProperty("disabled", true);
  });

  it("can be left to the user", async () => {
    const { onUpdate } = await show();
    click("switch", "Automatisch nach Updates suchen");
    expect(onUpdate).toHaveBeenCalledWith({ autoUpdateCheck: false });
  });

  it("says when a step could not be started", async () => {
    await show(
      { state: "ready" },
      { installUpdate: () => Promise.reject(new Error("file missing")) },
    );
    click("button", "Neu starten und installieren");
    await expectToast("file missing");
  });
});

describe("the diagnostics file", () => {
  it("is named once it was written", async () => {
    await show(
      {},
      { exportDiagnostics: async () => ({ path: "/tmp/diagnose.json" }) },
    );
    click("button", "Exportieren");
    await expectToast("Diagnose gespeichert: diagnose.json");
  });

  it("is not mentioned when the dialog was cancelled", async () => {
    await show({}, { exportDiagnostics: async () => ({ path: null }) });
    click("button", "Exportieren");
    await settle();
    expect(toasts()).toBe("");
    expect(disabled("Exportieren")).toBe(false);
  });

  it("is reported when it could not be written", async () => {
    await show(
      {},
      { exportDiagnostics: () => Promise.reject(new Error("disk full")) },
    );
    click("button", "Exportieren");
    await expectToast("disk full");
  });
});

describe("deleting all data", () => {
  const CONFIRM = "Endgültig löschen und neu starten";

  it("needs a confirmation", async () => {
    const { api } = await show();
    click("button", "Alle Daten löschen");
    expect(screen.getByRole("dialog").textContent).toContain(
      "Wirklich alle lokalen Daten löschen?",
    );
    click("button", "Abbrechen");
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.resetAllData).not.toHaveBeenCalled();
  });

  it("locks the dialog until the app restarts", async () => {
    const answer = deferred<{ ok: boolean }>();
    await show({}, { resetAllData: () => answer.promise });
    click("button", "Alle Daten löschen");
    click("button", CONFIRM);
    await answer.resolve({ ok: true });
    expect(disabled(CONFIRM)).toBe(true);
    expect(disabled("Abbrechen")).toBe(true);
  });

  it("can be tried again when it was cancelled or failed", async () => {
    const { api } = await show(
      {},
      { resetAllData: async () => ({ ok: false }) },
    );
    click("button", "Alle Daten löschen");
    click("button", CONFIRM);
    await settle();
    expect(disabled(CONFIRM)).toBe(false);
    api.resetAllData.mockRejectedValue(new Error("file in use"));
    click("button", CONFIRM);
    await expectToast("file in use");
    expect(disabled(CONFIRM)).toBe(false);
  });
});
