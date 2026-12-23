// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import type { UpdateStatus } from "@shared/ipc-schema";
import type { Settings } from "@shared/types";
import { AppSupportCard, isUpdateWaiting } from "./AppSupportCard";

vi.mock("@renderer/lib/notify", () => ({
  notify: { failed: vi.fn(), exported: vi.fn() },
}));
// Replaced at build time (electron.vite.config.ts).
vi.stubGlobal("__APP_VERSION__", "0.8.0");

const RELEASE_URL =
  "https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.9.0";

function status(partial: Partial<UpdateStatus>): UpdateStatus {
  return {
    state: "available",
    currentVersion: "0.8.0",
    latestVersion: "0.9.0",
    releaseUrl: RELEASE_URL,
    canAutoInstall: false,
    ...partial,
  };
}

/** The card with this update status; a waiting update unfolds it. */
function renderCard(
  current: UpdateStatus,
): ReturnType<typeof renderWithProviders> {
  return renderWithProviders(
    <AppSupportCard
      settings={{} as Settings}
      onUpdateSettings={async () => {}}
    />,
    {
      api: {
        getPolicy: async () => ({ policy: {} }),
        updateStatus: async () => current,
        onUpdateStatus: () => () => {},
        downloadUpdate: async () => current,
        installUpdate: async () => ({ ok: true }),
      } as never,
    },
  );
}

describe("AppSupportCard updates", () => {
  it("counts an offered and a downloaded update as waiting", () => {
    expect(isUpdateWaiting(status({ state: "available" }))).toBe(true);
    expect(isUpdateWaiting(status({ state: "ready" }))).toBe(true);
    expect(isUpdateWaiting(status({ state: "up-to-date" }))).toBe(false);
    expect(isUpdateWaiting(null)).toBe(false);
  });

  it("downloads the disk image on macOS instead of linking to GitHub", async () => {
    const { api } = renderCard(status({ canDownload: true }));
    const download = await screen.findByRole("button", {
      name: "Herunterladen",
    });
    expect(screen.getByRole("status").textContent).toContain("Disk-Image");
    expect(screen.queryByRole("link", { name: "Download-Seite öffnen" })).toBe(
      null,
    );
    fireEvent.click(download);
    await waitFor(() => expect(api.downloadUpdate).toHaveBeenCalledTimes(1));
  });

  it("links to the release page where the app cannot download", async () => {
    renderCard(status({}));
    const link = await screen.findByRole("link", {
      name: "Download-Seite öffnen",
    });
    expect(link.getAttribute("href")).toBe(RELEASE_URL);
    expect(screen.queryByRole("button", { name: "Herunterladen" })).toBe(null);
  });

  it("opens the downloaded disk image again and says how to install it", async () => {
    const { api } = renderCard(status({ state: "ready", canDownload: true }));
    const open = await screen.findByRole("button", {
      name: "Disk-Image öffnen",
    });
    expect(screen.getByRole("status").textContent).toContain("Beende die App");
    expect(
      screen.queryByRole("button", { name: "Neu starten und installieren" }),
    ).toBe(null);
    fireEvent.click(open);
    await waitFor(() => expect(api.installUpdate).toHaveBeenCalledTimes(1));
  });

  it("restarts into the installer on Windows", async () => {
    renderCard(status({ state: "ready", canAutoInstall: true }));
    expect(
      await screen.findByRole("button", {
        name: "Neu starten und installieren",
      }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Disk-Image öffnen" })).toBe(
      null,
    );
  });

  it("keeps the release page reachable after a failed download", async () => {
    renderCard(
      status({ state: "error", canDownload: true, message: "HTTP 503" }),
    );
    // An error is not a waiting update: the card starts folded.
    fireEvent.click(
      await screen.findByRole("button", { name: /App & Support/ }),
    );
    const link = await screen.findByRole("link", {
      name: "Download-Seite öffnen",
    });
    expect(link.getAttribute("href")).toBe(RELEASE_URL);
  });

  it("does not report a failure while a release waits for its signature", async () => {
    renderCard(status({ state: "error", problem: "not-signed-yet" }));
    fireEvent.click(
      await screen.findByRole("button", { name: /App & Support/ }),
    );
    const text = await screen.findByText(/noch nicht freigegeben/);
    expect(text.className).not.toContain("destructive");
  });
});
