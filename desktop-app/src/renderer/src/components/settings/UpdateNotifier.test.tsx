// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { UpdateStatus } from "@shared/ipc-schema";
import {
  click,
  expectToast,
  renderApp,
  route,
  settle,
  subscription,
  toasts,
} from "@renderer/test/settingsFixtures";
import { UpdateNotifier } from "./UpdateNotifier";

const AVAILABLE: UpdateStatus = {
  state: "available",
  currentVersion: "1.0.0",
  latestVersion: "1.1.0",
  canAutoInstall: true,
};

function start(first: UpdateStatus | null = null): {
  emit: (status: UpdateStatus) => Promise<void>;
  unmount: () => void;
  unsubscribe: () => void;
} {
  const updates = subscription<UpdateStatus>();
  const { unmount } = renderApp(<UpdateNotifier />, {
    api: {
      updateStatus: async () =>
        first ?? { ...AVAILABLE, state: "idle", latestVersion: undefined },
      onUpdateStatus: updates.method,
    },
  });
  return { emit: updates.emit, unmount, unsubscribe: updates.unsubscribe };
}

describe("UpdateNotifier", () => {
  it("announces a new version and leads to it", async () => {
    start(AVAILABLE);
    await expectToast("Version 1.1.0 ist verfügbar");
    fireEvent.click(screen.getByRole("button", { name: "Ansehen" }));
    expect(route()).toBe("/settings?section=general");
  });

  it("announces each step of a version once", async () => {
    const { emit } = start();
    await settle();
    await emit(AVAILABLE);
    await expectToast("Version 1.1.0 ist verfügbar");
    // Closed by the user: the same news does not come back.
    click("button", "Schließen");
    await waitFor(() => expect(toasts()).toBe(""));
    await emit({ ...AVAILABLE });
    await emit({ ...AVAILABLE, state: "downloading", progress: 0.5 });
    await emit({ ...AVAILABLE, state: "ready" });
    await expectToast("wird beim Neustart installiert");
    expect(toasts()).not.toContain("ist verfügbar");
  });

  it("is quiet without a new version, and about an opened disk image", async () => {
    const { emit, unmount, unsubscribe } = start();
    await settle();
    await emit({ ...AVAILABLE, state: "up-to-date" });
    await emit({ ...AVAILABLE, state: "ready", canAutoInstall: false });
    expect(toasts()).toBe("");
    // A later version still comes through, after which nothing listens.
    await emit({ ...AVAILABLE, latestVersion: "1.2.0" });
    await expectToast("Version 1.2.0 ist verfügbar");
    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });
});
