// @vitest-environment jsdom
import { useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type { IpcResponse, ModelDownloadChunk } from "@shared/ipc-schema";
import { MODEL_RELEASE } from "@shared/model-release";
import {
  chunkStream,
  click,
  expectToast,
  renderApp,
  settle,
  toasts,
  type DrmApi,
  type FakeApi,
} from "@renderer/test/settingsFixtures";
import { ModelInstallWizard } from "./ModelInstallWizard";

type Status = IpcResponse["model:status"];
const MB = 1024 * 1024;
const STATUS: Status = {
  available: false,
  installDir: "test-folder",
  downloadConfigured: true,
  active: null,
  recommended: { name: "test-model", version: "1" },
};
const RECOMMENDED: Status["active"] = {
  name: "test-model",
  version: "1",
  kind: "recommended",
  id: "recommended",
  defaultConfidence: 0.4,
};

let download = chunkStream<[string], ModelDownloadChunk>();
beforeEach(() => {
  download = chunkStream();
});

/** The wizard as the settings open it; closing it unmounts the dialog. */
async function open(
  status: Partial<Status> = {},
  api: Partial<DrmApi> = {},
): Promise<{ api: FakeApi; unmount: () => void }> {
  function Page(): React.JSX.Element {
    const [shown, setShown] = useState(true);
    return <ModelInstallWizard open={shown} onOpenChange={setShown} />;
  }
  const view = renderApp(<Page />, {
    api: {
      modelStatus: async () => ({ ...STATUS, ...status }),
      downloadModel: download.method,
      ...api,
    },
  });
  await settle();
  return view;
}
const button = (name: string): HTMLElement | null =>
  screen.queryByRole("button", { name });
const radio = (name: RegExp): HTMLElement =>
  screen.getByRole("radio", { name });

describe("installing a model", () => {
  it("offers the recommended one first and loads it", async () => {
    const { api } = await open();
    expect(
      radio(new RegExp(MODEL_RELEASE.label)).getAttribute("aria-checked"),
    ).toBe("true");
    click("button", "Jetzt herunterladen");
    expect(download.requests).toEqual([["recommended"]]);
    expect(button("Eigenes Modell laden…")).toBeNull();

    await download.send({
      type: "progress",
      receivedBytes: 10 * MB,
      totalBytes: null,
    });
    expect(screen.getByText("10 MB")).toBeTruthy();
    await download.send({
      type: "progress",
      receivedBytes: 20 * MB,
      totalBytes: 40 * MB,
    });
    expect(screen.getByText("20 MB / 40 MB")).toBeTruthy();

    await download.send({ type: "done" });
    expect(
      screen.getByText(/die Fahrzeugerkennung ist jetzt aktiv/),
    ).toBeTruthy();
    click("button", "Weiter");
    await settle();
    expect(api.setSettings).toHaveBeenCalledWith({
      setupWizardCompleted: true,
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("can be another model than the active one", async () => {
    await open({ available: true, active: RECOMMENDED });
    // Nothing to install while the active one is chosen.
    expect(button("Installieren")).toBeNull();
    expect(button("Schließen")).toBeTruthy();
    fireEvent.click(radio(/^YOLO26s OBB/));
    click("button", "Installieren");
    expect(download.requests).toEqual([["yolo26s-obb"]]);
  });

  it("can be stopped and started again", async () => {
    await open();
    click("button", "Jetzt herunterladen");
    await download.send({
      type: "progress",
      receivedBytes: 10 * MB,
      totalBytes: 40 * MB,
    });
    click("button", "Abbrechen");
    expect(download.cancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/ MB \//)).toBeNull();
    click("button", "Jetzt herunterladen");
    expect(download.requests).toHaveLength(2);
  });

  it.each(["closing the window", "leaving the page"])(
    "stops when %s",
    async (how) => {
      const { unmount } = await open();
      click("button", "Jetzt herunterladen");
      if (how === "leaving the page") unmount();
      else fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      await settle();
      expect(download.cancel).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );

  it("is not cancelled after it ended", async () => {
    const { unmount } = await open();
    click("button", "Jetzt herunterladen");
    await download.send({ type: "done" });
    unmount();
    expect(download.cancel).not.toHaveBeenCalled();
  });

  it("says why it failed and offers another try", async () => {
    await open();
    click("button", "Jetzt herunterladen");
    await download.send({ type: "error", message: "checksum mismatch" });
    expect(
      screen.getByText("Download fehlgeschlagen: checksum mismatch"),
    ).toBeTruthy();
    click("button", "Jetzt herunterladen");
    expect(screen.queryByText(/^Download fehlgeschlagen/)).toBeNull();
    expect(download.requests).toHaveLength(2);
  });

  it("names the folder when there is no download", async () => {
    await open({ downloadConfigured: false });
    expect(screen.getByText("test-folder")).toBeTruthy();
    expect(button("Jetzt herunterladen")).toBeNull();
    click("button", "Schließen");
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("learns only while loading that there is no download", async () => {
    await open();
    click("button", "Jetzt herunterladen");
    await download.send({ type: "unavailable" });
    expect(screen.getByText("test-folder")).toBeTruthy();
  });
});

describe("an own model", () => {
  const IMPORT = "Eigenes Modell laden…";

  it("is taken over and shown as the active one", async () => {
    const { api } = await open(
      {},
      {
        importModel: async () => ({ ok: true, name: "my-model", version: "3" }),
      },
    );
    api.modelStatus.mockResolvedValue({
      ...STATUS,
      available: true,
      active: {
        ...RECOMMENDED,
        name: "my-model",
        version: "3",
        kind: "custom",
        id: null,
      },
    });
    click("button", IMPORT);
    await expectToast("Eigenes Modell my-model 3 ist jetzt aktiv.");
    expect(screen.getByText("Eigenes Modell, nicht geprüft")).toBeTruthy();
    expect(
      screen.getByText("Aktives Modell").parentElement?.textContent,
    ).toContain("my-model 3");
  });

  it("is refused with the reason", async () => {
    await open(
      {},
      {
        importModel: async () => ({ ok: false, reason: "noManifest" }),
      },
    );
    click("button", IMPORT);
    await expectToast(
      "Das Modell wurde nicht übernommen.",
      "keine Manifest-Datei",
    );
  });

  it("is reported when the app itself failed", async () => {
    await open(
      {},
      { importModel: () => Promise.reject(new Error("no access")) },
    );
    click("button", IMPORT);
    await expectToast("Das Modell wurde nicht übernommen.", "no access");
  });

  it("is not mentioned when no file was chosen", async () => {
    await open(
      {},
      {
        importModel: async () => ({ ok: false, reason: "canceled" }),
      },
    );
    click("button", IMPORT);
    await settle();
    expect(toasts()).toBe("");
  });
});
