// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type { HfModelFiles, OllamaPullChunk } from "@shared/ipc-schema";
import {
  chunkStream,
  click,
  deferred,
  renderApp,
  settle,
  type,
  type DrmApi,
  type FakeApi,
} from "@renderer/test/settingsFixtures";
import {
  HuggingFaceModelBrowser,
  isUnfilteredModel,
} from "./HuggingFaceModelBrowser";

const GB = 1024 ** 3;
const MODELS = [
  { id: "testlab/mini-GGUF", downloads: 12_000, likes: 40 },
  { id: "testlab/mini-uncensored-GGUF", downloads: 900, likes: 3 },
];
const FILES: HfModelFiles = {
  repoId: "testlab/mini-GGUF",
  gated: true,
  parameters: 7_000_000_000,
  contextLength: 32_768,
  quants: [
    { tag: "Q2_K", file: "q2.gguf", sizeBytes: 500 * 1024 ** 2 },
    { tag: "Q4_K_M", file: "q4.gguf", sizeBytes: 4.5 * GB },
    { tag: "F16", file: "f16.gguf", sizeBytes: 14 * GB },
  ],
};

let pulls = chunkStream<[string], OllamaPullChunk>();
const onInstalled = vi.fn<(model: string) => void>();

beforeEach(() => {
  pulls = chunkStream();
  onInstalled.mockReset();
});

async function browse(
  api: Partial<DrmApi> = {},
  canInstall = true,
): Promise<{ api: FakeApi; unmount: () => void }> {
  const view = renderApp(
    <HuggingFaceModelBrowser
      canInstall={canInstall}
      onInstalled={onInstalled}
    />,
    {
      api: {
        searchHfModels: async () => MODELS,
        hfModelFiles: async () => FILES,
        pullOllamaModel: pulls.method,
        ...api,
      },
    },
  );
  click("button", "Modell von Hugging Face installieren");
  await settle();
  return view;
}

const repo = (): HTMLElement =>
  screen.getByRole("button", { name: /^testlab\/mini-GGUF/ });
async function openRepo(): Promise<void> {
  fireEvent.click(repo());
  await settle();
}
/** The install button of a variant. */
const install = (tag: string): HTMLButtonElement =>
  screen
    .getByText(tag)
    .closest("li")!
    .querySelector<HTMLButtonElement>("button")!;

describe("searching", () => {
  it("starts with what is popular, once the section is opened", async () => {
    const { api } = await browse();
    expect(api.searchHfModels).toHaveBeenCalledWith("", "trending");
    expect(repo().textContent).toContain("12.000");
    // Closing and opening again does not ask again.
    click("button", "Modell von Hugging Face installieren");
    click("button", "Modell von Hugging Face installieren");
    await settle();
    expect(api.searchHfModels).toHaveBeenCalledTimes(1);
  });

  it("searches for the typed name in the chosen order", async () => {
    const { api } = await browse();
    click("radio", "Meiste Downloads");
    await settle();
    expect(api.searchHfModels).toHaveBeenLastCalledWith("", "downloads");
    type(screen.getByPlaceholderText(/^z\. B\. qwen/), " mini ");
    click("button", "Suchen");
    await settle();
    expect(api.searchHfModels).toHaveBeenLastCalledWith("mini", "downloads");
    // Pressing the active order again keeps it.
    click("radio", "Meiste Downloads");
    await settle();
    expect(api.searchHfModels).toHaveBeenCalledTimes(3);
  });

  it("says when nothing was found or the search failed", async () => {
    const { api } = await browse({ searchHfModels: async () => [] });
    expect(
      screen.getByText("Keine passenden GGUF-Modelle gefunden."),
    ).toBeTruthy();
    api.searchHfModels.mockRejectedValue(new Error("offline"));
    click("button", "Suchen");
    await settle();
    expect(screen.getByText("Suche fehlgeschlagen: offline")).toBeTruthy();
  });

  it("hides models without safety training until asked", async () => {
    await browse();
    expect(screen.queryByText("testlab/mini-uncensored-GGUF")).toBeNull();
    fireEvent.click(
      screen.getByLabelText(
        "1 Modell mit entfernten Sicherheitsfiltern anzeigen",
      ),
    );
    expect(
      screen.getByRole("button", { name: /mini-uncensored/ }).textContent,
    ).toContain("Sicherheitsfilter entfernt");
  });

  it("recognises such models by their name", () => {
    expect(isUnfilteredModel("testlab/Mini-Abliterated")).toBe(true);
    expect(isUnfilteredModel("testlab/mini-instruct")).toBe(false);
  });
});

describe("the variants of a model", () => {
  it("show their size, the recommended one and what is too large", async () => {
    const { api } = await browse();
    await openRepo();
    expect(api.hfModelFiles).toHaveBeenCalledWith("testlab/mini-GGUF");
    const row = (tag: string): string =>
      screen.getByText(tag).closest("li")?.textContent ?? "";
    expect(row("Q2_K")).toContain("500 MB");
    expect(row("Q4_K_M")).toContain("4,5 GB");
    expect(row("Q4_K_M")).toContain("Empfohlen");
    expect(row("F16")).toContain("mehr als 16 GB Speicher");
    expect(screen.getByText(/Parameter$/)).toBeTruthy();
    expect(
      screen.getByText("Zugriff auf Hugging Face erforderlich"),
    ).toBeTruthy();

    // Read once; the second opening uses the same answer.
    await openRepo();
    await openRepo();
    expect(api.hfModelFiles).toHaveBeenCalledTimes(1);
  });

  it("says when there is none to install, or when they cannot be read", async () => {
    const { api } = await browse({
      hfModelFiles: () => Promise.reject(new Error("404")),
    });
    await openRepo();
    expect(
      screen.getByText("Dateien konnten nicht geladen werden: 404"),
    ).toBeTruthy();
    await openRepo();
    api.hfModelFiles.mockResolvedValue({
      repoId: "testlab/mini-GGUF",
      gated: false,
      quants: [],
    });
    await openRepo();
    expect(screen.getByText(/^Keine einzeln installierbaren/)).toBeTruthy();
  });

  it("waits for the answer", async () => {
    const files = deferred<HfModelFiles>();
    await browse({ hfModelFiles: () => files.promise });
    await openRepo();
    expect(screen.queryByText("Q4_K_M")).toBeNull();
    await files.resolve(FILES);
    expect(screen.getByText("Q4_K_M")).toBeTruthy();
  });

  it("cannot be installed into another program", async () => {
    await browse({}, false);
    await openRepo();
    expect(install("Q4_K_M").disabled).toBe(true);
    expect(
      screen.getByText(/^Installation direkt aus der App funktioniert mit/),
    ).toBeTruthy();
  });
});

describe("installing", () => {
  const MODEL = "hf.co/testlab/mini-GGUF:Q4_K_M";

  it("shows the progress and hands over the model", async () => {
    await browse();
    await openRepo();
    fireEvent.click(install("Q4_K_M"));
    expect(pulls.requests).toEqual([[MODEL]]);
    expect(screen.getByText("Download startet…")).toBeTruthy();
    expect(install("Q2_K").disabled).toBe(true);

    await pulls.send({
      type: "progress",
      status: "pulling",
      completedBytes: 1 * GB,
      totalBytes: 4 * GB,
    });
    expect(screen.getByText("pulling · 1 GB / 4 GB")).toBeTruthy();

    await pulls.send({ type: "done", model: MODEL });
    expect(onInstalled).toHaveBeenCalledWith(MODEL);
    expect(screen.queryByText(MODEL)).toBeNull();
    expect(install("Q2_K").disabled).toBe(false);
  });

  it("can be cancelled", async () => {
    await browse();
    await openRepo();
    fireEvent.click(install("Q4_K_M"));
    click("button", "Abbrechen");
    expect(pulls.cancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(MODEL)).toBeNull();
    expect(onInstalled).not.toHaveBeenCalled();
    expect(install("Q4_K_M").disabled).toBe(false);
  });

  it("stops when the page is left", async () => {
    const { unmount } = await browse();
    await openRepo();
    fireEvent.click(install("Q4_K_M"));
    unmount();
    expect(pulls.cancel).toHaveBeenCalledTimes(1);
  });

  it("says what went wrong and allows another try", async () => {
    await browse();
    await openRepo();
    fireEvent.click(install("Q4_K_M"));
    await pulls.send({ type: "error", code: "error", message: "disk full" });
    expect(
      screen.getByText("Installation fehlgeschlagen: disk full"),
    ).toBeTruthy();
    click("button", "Ausblenden");
    expect(screen.queryByText(/^Installation fehlgeschlagen/)).toBeNull();
    fireEvent.click(install("Q4_K_M"));
    expect(pulls.requests).toHaveLength(2);
  });

  it("leads to Ollama when it does not run", async () => {
    await browse();
    await openRepo();
    fireEvent.click(install("Q4_K_M"));
    await pulls.send({
      type: "error",
      code: "unreachable",
      message: "ECONNREFUSED",
    });
    expect(screen.getByText(/^Ollama ist nicht erreichbar/)).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "ollama.com/download" })
        .getAttribute("href"),
    ).toBe("https://ollama.com/download");
    expect(screen.queryByText(/ECONNREFUSED/)).toBeNull();
  });
});
