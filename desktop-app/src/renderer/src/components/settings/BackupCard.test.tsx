// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { BackupCard } from "./BackupCard";
import { AiPolicyNotice, ManagedLock } from "./ManagedPolicy";

const notifyMock = vi.hoisted(() => ({
  exported: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  failed: vi.fn(),
}));
vi.mock("@renderer/lib/notify", () => ({ notify: notifyMock }));

// The policy is read once per page load (module cache), so one policy serves
// every test of this file.
const policyApi = {
  getPolicy: async () => ({
    policy: { ai: { mode: "off" }, geocoding: { cacheDays: 7 } },
  }),
};

function openCard(
  api: Record<string, unknown> = {},
): ReturnType<typeof renderWithProviders> {
  const result = renderWithProviders(<BackupCard />, {
    api: { ...policyApi, ...api } as never,
  });
  fireEvent.click(screen.getByRole("button", { name: /Datensicherung/ }));
  return result;
}

describe("BackupCard", () => {
  it("creates a backup through the preload and reports the path", async () => {
    const { api } = openCard({
      createBackup: async () => ({ path: "/tmp/backup.db" }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Backup erstellen" }));
    await waitFor(() => expect(api.createBackup).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(notifyMock.exported).toHaveBeenCalledWith(
        "settings.backup.create.saved",
        "/tmp/backup.db",
      ),
    );
  });

  it("stays quiet when the backup dialog was cancelled", async () => {
    notifyMock.exported.mockClear();
    const { api } = openCard({ createBackup: async () => ({ path: null }) });
    fireEvent.click(screen.getByRole("button", { name: "Backup erstellen" }));
    await waitFor(() => expect(api.createBackup).toHaveBeenCalled());
    expect(notifyMock.exported).not.toHaveBeenCalled();
  });

  it("explains why a rejected backup was not restored", async () => {
    const { api } = openCard({
      restoreBackup: async () => ({ state: "rejected", problem: "damaged" }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Wiederherstellen" }));
    await waitFor(() => expect(api.restoreBackup).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith(
        "Backup nicht wiederhergestellt",
        { description: "Die Datenbank in der Datei ist beschädigt." },
      ),
    );
    // Free again afterwards.
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Wiederherstellen" }),
      ).toHaveProperty("disabled", false),
    );
  });

  it("keeps the buttons busy while the app restarts", async () => {
    openCard({ restoreBackup: async () => ({ state: "restarting" }) });
    fireEvent.click(screen.getByRole("button", { name: "Wiederherstellen" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Backup erstellen" }),
      ).toHaveProperty("disabled", true),
    );
  });

  it("empties the geocoding cache and reports the count", async () => {
    const { api } = openCard({
      clearGeocodingCache: async () => ({ removed: 3 }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Leeren" }));
    await waitFor(() => expect(api.clearGeocodingCache).toHaveBeenCalled());
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith("3 Einträge gelöscht"),
    );
  });

  it("names the cache lifetime from the policy", async () => {
    openCard();
    expect(await screen.findByText(/nach 7 Tagen/)).toBeTruthy();
  });
});

describe("managed policy", () => {
  it("shows the reason in a tooltip on a locked control", async () => {
    renderWithProviders(
      <ManagedLock locked>
        <button type="button" disabled>
          Cloud-KI
        </button>
      </ManagedLock>,
    );
    const button = screen.getByRole("button", { name: "Cloud-KI" });
    expect(button).toHaveProperty("disabled", true);
    // Screen readers get the reason as text.
    expect(screen.getByText("Von deiner IT festgelegt")).toBeTruthy();
    fireEvent.focus(button.parentElement as HTMLElement);
    const tip = await screen.findByRole("tooltip");
    expect(tip.textContent).toBe("Von deiner IT festgelegt");
  });

  it("renders an unlocked control as it is, without a hint", () => {
    renderWithProviders(
      <ManagedLock locked={false}>
        <button type="button">Cloud-KI</button>
      </ManagedLock>,
    );
    expect(screen.queryByText("Von deiner IT festgelegt")).toBeNull();
  });

  it("tells that IT switched the AI off", async () => {
    renderWithProviders(<AiPolicyNotice />, { api: policyApi as never });
    expect(
      await screen.findByText(/Deine IT hat die KI-Funktionen .* abgeschaltet/),
    ).toBeTruthy();
  });
});
