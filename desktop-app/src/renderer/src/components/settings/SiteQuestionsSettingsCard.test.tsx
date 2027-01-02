// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import type { DecisionSettings } from "@shared/decision-engines";
import type { OllamaPullChunk } from "@shared/ipc-schema";
import type {
  DecisionEngine,
  SiteAnswer,
  SiteQuestionExample,
} from "@shared/site-questions";
import type { Settings } from "@shared/types";
import {
  choose,
  chunkStream,
  click,
  expectToast,
  NO_AI,
  renderCard,
  settle,
  site,
  type,
  unfold,
  WITH_AI,
  type DrmApi,
} from "@renderer/test/settingsFixtures";
import { useAppStore } from "@renderer/store/appStore";
import { SiteQuestionsSettingsCard } from "./SiteQuestionsSettingsCard";

beforeEach(() => unfold("settings.siteQuestions"));

/** The card while this engine answers the questions. */
async function show(
  engine: DecisionEngine | null,
  options: {
    decisions?: Partial<DecisionSettings>;
    base?: Settings;
    local?: boolean;
    api?: Partial<DrmApi>;
    failing?: Error;
    llmReady?: boolean;
  } = {},
): Promise<ReturnType<typeof renderCard>> {
  const view = renderCard(
    (props) => (
      <SiteQuestionsSettingsCard {...props} llmReady={options.llmReady} />
    ),
    {
      settings: {
        ...(options.base ?? NO_AI),
        ...(options.decisions
          ? { decisions: { engine: "auto", ...options.decisions } }
          : {}),
      },
      failing: options.failing,
      api: {
        getSettings: async () => NO_AI,
        decisionEngine: async () => ({
          engine,
          model: engine ? "test-model" : "",
          local: options.local ?? false,
        }),
        localDecisionModels: async () => ({
          reachable: true,
          installed: [],
          remote: [],
        }),
        siteQuestionExamples: async () => [],
        ...options.api,
      },
    },
  );
  await settle();
  return view;
}

const blur = (label: string, value: string): void => {
  const field = screen.getByRole("textbox", { name: new RegExp(`^${label}`) });
  type(field, value);
  fireEvent.blur(field);
};

describe("who answers the site questions", () => {
  it("is nobody until a model is set up", async () => {
    await show(null);
    expect(screen.getByText("Nicht eingerichtet")).toBeTruthy();
    expect(screen.getByText(/^Kein Modell eingerichtet/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Verbindung testen" }),
    ).toBeNull();
  });

  it.each([
    [true, "Das Luftbild bleibt auf diesem Computer."],
    [false, "Das Luftbild wird dorthin gesendet."],
  ])("says where the image goes (local: %s)", async (local, text) => {
    await show("systemone", { local });
    expect(screen.getByText("Eingerichtet")).toBeTruthy();
    expect(
      screen.getByText(new RegExp(`\\(test-model\\).*${text}`)),
    ).toBeTruthy();
  });

  it("is not the AI model while the AI assistant is not ready", async () => {
    await show("llm", { base: WITH_AI, llmReady: false });
    expect(screen.getByText("Nicht eingerichtet")).toBeTruthy();
    expect(
      screen.getByText(/^Der KI-Assistent ist noch nicht eingerichtet/),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Verbindung testen" }),
    ).toBeNull();
  });

  it("is the AI model once the assistant is set up", async () => {
    await show("llm", { base: WITH_AI });
    expect(screen.getByText("Eingerichtet")).toBeTruthy();
    expect(screen.getByText(/in Worten, ohne/)).toBeTruthy();
  });

  it("can be chosen", async () => {
    const { api, onUpdate } = await show("openai", {
      decisions: { openaiModel: "kept-model" },
    });
    const loads = api.decisionEngine.mock.calls.length;
    await choose(/Wer antwortet/, "Gemini Decisions API");
    await settle();
    expect(onUpdate).toHaveBeenCalledWith({
      decisions: { engine: "google", openaiModel: "kept-model" },
    });
    // The rest of the app learns of it.
    expect(api.decisionEngine.mock.calls.length).toBeGreaterThan(loads);
  });
});

describe("the connection test", () => {
  const run = async (
    testDecisionEngine: DrmApi["testDecisionEngine"],
  ): Promise<ReturnType<typeof renderCard>> => {
    const view = await show("openai", { api: { testDecisionEngine } });
    click("button", "Verbindung testen");
    await settle();
    return view;
  };

  it("shows how sure the model was", async () => {
    const { api } = await run(async () => ({
      ok: true,
      engine: "openai",
      model: "m1",
      probability: 0.914,
    }));
    expect(api.testDecisionEngine).toHaveBeenCalledWith("openai");
    expect(
      screen.getByText("Verbunden (m1): Testfrage mit 91 % „ja“ beantwortet."),
    ).toBeTruthy();
  });

  it("says when a model gives no probability", async () => {
    await run(async () => ({
      ok: true,
      engine: "openai",
      model: "m1",
      probability: null,
    }));
    expect(screen.getByText(/^Eingerichtet \(m1\)/)).toBeTruthy();
  });

  it("names the reason of a failure", async () => {
    await run(async () => ({
      ok: false,
      engine: "openai",
      model: "m1",
      probability: null,
      error: "bad key",
    }));
    expect(screen.getByText("Test fehlgeschlagen: bad key")).toBeTruthy();
  });

  it("explains that a model needs more memory", async () => {
    await run(async () => ({
      ok: false,
      engine: "openai",
      model: "m1",
      probability: null,
      error: "model requires 11.5 GiB but only 9.2 GiB are available",
    }));
    expect(screen.getByText(/Es braucht 11.5 GiB, frei sind 9.2/)).toBeTruthy();
  });

  it("reports an error of the app itself", async () => {
    await run(() => Promise.reject(new Error("crashed")));
    expect(screen.getByText("Test fehlgeschlagen: crashed")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Verbindung testen" }),
    ).toHaveProperty("disabled", false);
  });
});

describe("addresses, models and keys", () => {
  it("stores the model of OpenAI, and nothing when it did not change", async () => {
    const { onUpdate } = await show("openai", {
      decisions: { openaiModel: "m1" },
    });
    blur("Modell", " m1 ");
    await settle();
    expect(onUpdate).not.toHaveBeenCalled();
    blur("Modell", "m2");
    await settle();
    expect(onUpdate).toHaveBeenCalledWith({
      decisions: { engine: "auto", openaiModel: "m2" },
    });
  });

  it("stores and removes the key of Google", async () => {
    const { api, onUpdate } = await show("google", {
      decisions: { hasGoogleKey: true },
    });
    const field = screen.getByPlaceholderText(
      "Schlüssel gespeichert (Schlüsselbund)",
    );
    type(field, "test-key");
    click("button", "Speichern");
    await expectToast("Schlüssel gespeichert");
    expect(api.setDecisionKey).toHaveBeenCalledWith("google", "test-key");
    expect(field).toHaveProperty("value", "");

    click("button", "Entfernen");
    await expectToast("Schlüssel entfernt");
    expect(api.setDecisionKey).toHaveBeenLastCalledWith("google", "");
    blur("Modell", "m2");
    await settle();
    expect(onUpdate).toHaveBeenLastCalledWith({
      decisions: { engine: "auto", hasGoogleKey: true, googleModel: "m2" },
    });
  });

  it("keeps a typed key that could not be stored", async () => {
    await show("systemone", {
      api: { setDecisionKey: () => Promise.reject(new Error("no keychain")) },
    });
    const field = screen.getByPlaceholderText("Kein Schlüssel gespeichert");
    type(field, "test-key");
    click("button", "Speichern");
    await expectToast("no keychain");
    expect(field).toHaveProperty("value", "test-key");
    expect(screen.queryByRole("button", { name: "Entfernen" })).toBeNull();
  });

  it("stores the address and model of an own server", async () => {
    const { onUpdate } = await show("systemone");
    blur("Server-Adresse", "http://localhost:30000");
    blur("Modell", "m3");
    await settle();
    expect(onUpdate.mock.calls).toEqual([
      [
        {
          decisions: {
            engine: "auto",
            systemoneBaseUrl: "http://localhost:30000",
          },
        },
      ],
      [
        expect.objectContaining({
          decisions: expect.objectContaining({ systemoneModel: "m3" }),
        }),
      ],
    ]);
  });

  it("says when an address was refused", async () => {
    await show("systemone", { failing: new Error("not allowed") });
    blur("Server-Adresse", "ftp://server.example");
    await expectToast("Speichern fehlgeschlagen", "not allowed");
  });
});

describe("models in Ollama", () => {
  const LIQUID = "d1:2b";
  const row = (name: string): HTMLElement =>
    screen.getByText(name).closest("li")!;
  const inRow = (name: string, button: string | RegExp): HTMLElement =>
    within(row(name)).getByRole("button", { name: button });

  it("uses one that is installed", async () => {
    const { onUpdate } = await show("ollama", {
      decisions: { ollamaModel: "d3.1-nano" },
      api: {
        localDecisionModels: async () => ({
          reachable: true,
          installed: ["d3.1-nano:latest", LIQUID, "other-model:7b"],
          remote: [],
        }),
      },
    });
    expect(within(row("d3.1-nano")).getByText("gewählt")).toBeTruthy();
    expect(within(row("d3.1-nano")).queryByRole("button")).toBeNull();
    expect(
      screen.getByText("Außerdem installiert: other-model:7b"),
    ).toBeTruthy();
    fireEvent.click(inRow(LIQUID, "Verwenden"));
    await settle();
    expect(onUpdate).toHaveBeenCalledWith({
      decisions: { engine: "auto", ollamaModel: LIQUID },
    });
  });

  it("loads one and uses it then", async () => {
    const pull = chunkStream<[string], OllamaPullChunk>();
    const { onUpdate } = await show("ollama", {
      api: { pullOllamaModel: pull.method },
    });
    fireEvent.click(inRow(LIQUID, /^Laden/));
    expect(pull.requests).toEqual([[LIQUID]]);
    await pull.send({
      type: "progress",
      status: "pulling",
      completedBytes: 30,
      totalBytes: 120,
    });
    expect(inRow(LIQUID, /25 % Abbrechen/)).toBeTruthy();
    // One at a time.
    expect(inRow("clef", /^Laden/)).toHaveProperty("disabled", true);
    await pull.send({ type: "done", model: LIQUID });
    await expectToast("d1:2b installiert und gewählt");
    expect(onUpdate).toHaveBeenCalledWith({
      decisions: { engine: "auto", ollamaModel: LIQUID },
    });
  });

  it("stops loading when asked", async () => {
    const pull = chunkStream<[string], OllamaPullChunk>();
    const { onUpdate } = await show("ollama", {
      api: { pullOllamaModel: pull.method },
    });
    fireEvent.click(inRow(LIQUID, /^Laden/));
    fireEvent.click(inRow(LIQUID, /Abbrechen/));
    expect(pull.cancel).toHaveBeenCalledTimes(1);
    expect(inRow(LIQUID, /^Laden/)).toHaveProperty("disabled", false);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("says at the model why it could not be loaded", async () => {
    const pull = chunkStream<[string], OllamaPullChunk>();
    await show("ollama", { api: { pullOllamaModel: pull.method } });
    fireEvent.click(inRow(LIQUID, /^Laden/));
    await pull.send({ type: "error", code: "error", message: "disk full" });
    expect(within(row(LIQUID)).getByText("disk full")).toBeTruthy();
  });

  it("offers no download while Ollama does not run", async () => {
    const { api } = await show("ollama", {
      api: {
        localDecisionModels: async () => ({
          reachable: false,
          installed: [],
          remote: [],
        }),
      },
    });
    expect(screen.getByText(/^Ollama ist nicht erreichbar/)).toBeTruthy();
    expect(inRow(LIQUID, /^Laden/)).toHaveProperty("disabled", true);
    // Another address is looked at right away.
    const asked = api.localDecisionModels.mock.calls.length;
    blur("Ollama-Adresse", "http://localhost:11500");
    await settle();
    expect(api.localDecisionModels.mock.calls.length).toBe(asked + 1);
  });

  it("says when a change could not be stored", async () => {
    await show("ollama", { failing: new Error("disk full") });
    blur("Modell in Ollama", "my-model");
    await expectToast("Speichern fehlgeschlagen", "disk full");
  });

  it("warns when Ollama passes the image on", async () => {
    await show("ollama", { decisions: { ollamaModel: "big-model:cloud" } });
    expect(
      screen.getByText(/Ollama leitet jede Anfrage an ollama\.com weiter/),
    ).toBeTruthy();
  });
});

describe("the example images", () => {
  const EXAMPLE: SiteQuestionExample = {
    question: "hailNet",
    name: "Autohaus Musterfeld",
    imageCapturedAt: "2025-06-10",
    imageLabel: "Testbild",
    savedAt: "2026-03-02T09:00:00.000Z",
    thumbnail: "data:image/jpeg;base64,AAAA",
  };

  it("are listed and can be removed", async () => {
    const { api } = await show("openai", {
      api: {
        siteQuestionExamples: async () => [
          EXAMPLE,
          { ...EXAMPLE, question: "canopy", imageCapturedAt: null },
        ],
        removeSiteQuestionExample: async () => [],
      },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /^Beispielbilder.*2 von 3/ }),
    );
    expect(
      screen.getByRole("img", { name: "Beispielbild: Hagelnetz" }),
    ).toBeTruthy();
    expect(
      screen.getByText("Autohaus Musterfeld, Luftbild Datum unbekannt"),
    ).toBeTruthy();
    expect(screen.getAllByText("Kein Beispiel")).toHaveLength(1);
    click("button", "Beispiel für „Hagelnetz“ entfernen");
    await settle();
    expect(api.removeSiteQuestionExample).toHaveBeenCalledWith("hailNet");
    expect(screen.getAllByText("Kein Beispiel")).toHaveLength(3);
  });

  it("stay when they could not be removed", async () => {
    await show("openai", {
      api: {
        siteQuestionExamples: async () => [EXAMPLE],
        removeSiteQuestionExample: () => Promise.reject(new Error("locked")),
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Beispielbilder/ }));
    click("button", "Beispiel für „Hagelnetz“ entfernen");
    await expectToast("Speichern fehlgeschlagen", "locked");
    expect(screen.getAllByText("Kein Beispiel")).toHaveLength(2);
  });
});

describe("the limits of a screening run", () => {
  it("are stored with Enter and left alone with Escape", async () => {
    const { onUpdate } = await show("openai");
    click("button", /^Screening bis zur Prüfung: Grenzen für die KI/);
    const field = screen.getByLabelText(/^KI-Anfragen je Lauf/);
    type(field, "70");
    fireEvent.keyDown(field, { key: "Escape" });
    expect(field).toHaveProperty("value", "50");
    fireEvent.blur(field);
    expect(onUpdate).not.toHaveBeenCalled();
    type(field, "70");
    fireEvent.keyDown(field, { key: "Enter" });
    await settle();
    expect(onUpdate).toHaveBeenCalledWith({
      screeningBudget: { maxAiCalls: 70 },
    });
  });
});

describe("the comparison with one's own answers", () => {
  const AT = "2026-03-02T09:00:00.000Z";
  /** Locations both a model and a person answered; the model is right. */
  function answered(count: number, questionSet?: string): void {
    useAppStore.setState({
      dealerships: Array.from({ length: count }, (_, i) => {
        const yes = i % 2 === 0;
        const siteAnswers: SiteAnswer[] = [
          {
            question: "canopy",
            value: yes ? "yes" : "no",
            source: "model",
            at: AT,
            engine: "openai",
            model: "m1",
            probabilityKind: "decision",
            probabilities: { yes: yes ? 0.95 : 0.05 },
            questionSet,
          },
          {
            question: "canopy",
            value: yes ? "yes" : "no",
            source: "underwriter",
            at: AT,
          },
        ];
        return site(`s${i}`, `Autohaus ${i}`, { siteAnswers });
      }),
    });
  }

  it("has nothing to compare at first", async () => {
    await show("openai");
    expect(screen.getByText(/^Noch keine Standorte, an denen/)).toBeTruthy();
  });

  it("suggests no thresholds from a few answers", async () => {
    answered(6);
    await show("openai");
    const row = screen.getByRole("row", { name: /^Überdachung/ });
    expect(row.textContent).toContain("6 (3 ja)");
    expect(row.textContent).toContain("zu wenige Vergleiche");
    expect(
      screen.getByRole("button", { name: "Schwellen übernehmen" }),
    ).toHaveProperty("disabled", true);
    expect(screen.getByText(/frühere Fragen/)).toBeTruthy();
  });

  it("takes over the measured thresholds and drops them again", async () => {
    answered(40, "2");
    const { onUpdate } = await show("openai");
    expect(
      screen.getByRole("row", { name: /^Überdachung/ }).textContent,
    ).toMatch(/40 \(20 ja\).*100\s%.*ja ab \d+\s%, nein bis \d+\s%/);
    click("button", "Schwellen übernehmen");
    await expectToast("Schwellen gespeichert");
    const stored = onUpdate.mock.lastCall?.[0].decisions?.thresholds ?? {};
    expect(Object.values(stored)).toEqual([
      { canopy: expect.objectContaining({ n: 40 }) },
    ]);
    expect(
      screen.getByText(/^Gemessene Schwellen sind übernommen/),
    ).toBeTruthy();

    click("button", "Zurücksetzen");
    await settle();
    expect(onUpdate.mock.lastCall?.[0].decisions?.thresholds).toEqual({});
    expect(screen.queryByText(/^Gemessene Schwellen/)).toBeNull();
  });
});
