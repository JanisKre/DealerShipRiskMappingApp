// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { Question } from "@shared/dealer-questionnaire";
import type { SiteAnswer } from "@shared/site-questions";
import type { SiteCheck, SiteFindings } from "@shared/site-check";
import type { AnalyzedDealership } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { useDecisionStore } from "@renderer/store/decisionStore";
import {
  choose,
  makeBoundary,
  makeDetection,
  makeSite,
  NOW,
  pageText,
  renderDashboard,
  settle,
} from "@renderer/test/dashboardFixtures";
import {
  ChallengeSection,
  EvidenceMemoSection,
  QuestionnaireAnswersSection,
  SiteCheckSection,
} from "./AiInsightSections";
import { SiteQuestionsSection } from "./SiteQuestionsSection";

const withAi: Window["api"]["getSettings"] = async () =>
  ({ llm: { provider: "local", model: "test-model" } }) as never;
const withoutAi: Window["api"]["getSettings"] = async () => ({}) as never;

/** Renders a section for the stored site, as the detail dialog does. */
function Live({
  render,
}: Readonly<{
  render: (d: AnalyzedDealership) => React.JSX.Element;
}>): React.JSX.Element {
  return render(useAppStore((s) => s.dealerships[0]));
}
const stored = (): AnalyzedDealership => useAppStore.getState().dealerships[0];

async function show(
  render: (d: AnalyzedDealership) => React.JSX.Element,
  api: Partial<Window["api"]> = {},
  title?: string | RegExp,
): Promise<ReturnType<typeof renderDashboard>> {
  const view = renderDashboard(<Live render={render} />, {
    getSettings: withAi,
    ...api,
  });
  await settle();
  if (title) {
    press(title);
    await settle();
  }
  return view;
}
function press(name: string | RegExp): void {
  fireEvent.click(screen.getByRole("button", { name }));
}
const disabled = (name: string): boolean =>
  (screen.getByRole("button", { name }) as HTMLButtonElement).disabled;

/** A request that stays open until the test answers it. */
function pending<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  useAppStore.setState({
    sessionId: "s1",
    dealerships: [makeSite("a", { notes: "Vorhandene Notiz" })],
  });
});

describe("the weakest assumptions", () => {
  it("are listed with their weight and effect, without AI", async () => {
    useAppStore.setState({
      dealerships: [
        makeSite("a", {
          boundary: makeBoundary({ reviewRequired: true, confidence: 0.4 }),
        }),
      ],
    });
    await show(
      (d) => <ChallengeSection d={d} />,
      { getSettings: withoutAi },
      /Schwächste Annahmen/,
    );
    const text = pageText();
    expect(text).toContain("zur Prüfung markiert (Sicherheit 40 %)");
    expect(text).toContain("Die Hagel-EAL kann in beide Richtungen abweichen.");
    expect(
      screen.queryByRole("button", { name: "Gegenargument formulieren" }),
    ).toBeNull();
  });

  it("can be worded by the AI, from the listed points only", async () => {
    let send: Parameters<Window["api"]["llmStream"]>[1] = () => {};
    const { api } = await show(
      (d) => <ChallengeSection d={d} />,
      {
        llmStream: (_request, onChunk) => {
          send = onChunk;
          return () => undefined;
        },
      },
      /Schwächste Annahmen/,
    );
    press("Gegenargument formulieren");
    expect(JSON.stringify(api.llmStream.mock.calls[0][0])).toContain(
      "Autohaus A",
    );
    act(() => {
      send({ type: "token", token: "Der Bestand ist eine Momentaufnahme." });
      send({ type: "done", model: "test-model" });
    });
    expect(pageText()).toContain("Der Bestand ist eine Momentaufnahme.");
  });
});

const findings = (more: Partial<SiteFindings> = {}): SiteFindings => ({
  imageUsable: true,
  hailNet: "yes",
  canopy: "no",
  parkingStructure: "unclear",
  openAirShare: "most",
  note: "Netze im Norden.",
  ...more,
});
const check = (
  imageCapturedAt: string | null,
  more: Partial<SiteFindings> = {},
): SiteCheck => ({
  checkedAt: NOW,
  model: "seher-1",
  imageCapturedAt,
  imageLabel: "Landesluftbild",
  findings: findings(more),
});

describe("the look at the aerial image", () => {
  const open = (
    api: Partial<Window["api"]> = {},
  ): Promise<ReturnType<typeof renderDashboard>> =>
    show((d) => <SiteCheckSection d={d} />, api, /Luftbild-Check/);

  it("is not offered without an AI provider", async () => {
    await show((d) => <SiteCheckSection d={d} />, { getSettings: withoutAi });
    expect(screen.queryByText("Luftbild-Check (KI)")).toBeNull();
  });

  it("shows what was seen and answers the site questions with it", async () => {
    const answer = pending<{ current: SiteCheck; history: SiteCheck[] }>();
    const { api } = await open({ checkSite: () => answer.promise });
    press("Auf Hagelschutz prüfen");
    await settle();
    expect(api.checkSite).toHaveBeenCalledWith({
      siteId: "a",
      lat: 51,
      lon: 13,
      boundary: stored().boundary,
      history: false,
    });
    expect(disabled("Auf Hagelschutz prüfen")).toBe(true);
    expect(disabled("Zweitmeinung zur Grenze")).toBe(true);
    answer.resolve({ current: check("2026-05-01"), history: [] });
    await settle();
    const text = pageText();
    expect(text).toContain("Landesluftbild, Aufnahme 01.05.2026");
    expect(text).toContain("Hagelnetz: erkennbar");
    expect(text).toContain("Überdachung: nicht erkennbar");
    expect(text).toContain("Parkhaus: unklar");
    expect(text).toContain("Im Freien: die meisten");
    expect(text).toContain("Netze im Norden.");
    expect(text).toContain(
      "Hagelnetz: auf den geprüften Bildern mindestens seit 01.05.2026 erkennbar.",
    );
    expect(
      stored().siteAnswers?.map((a) => `${a.question} ${a.value}`),
    ).toEqual([
      "hailNet yes",
      "canopy no",
      "parkingStructure unclear",
      "openAirShare most",
    ]);
    // An observation: no figure moves.
    expect(stored().risk?.eal).toBe(4_032);
  });

  it("says since when protection is there from older images", async () => {
    const { api } = await open({
      checkSite: async () => ({
        current: check("2026-05-01"),
        history: [
          check("2024-05-01", { note: "" }),
          check("2022-05-01", { hailNet: "no", note: "" }),
          check(null, { imageUsable: false, note: "" }),
        ],
      }),
    });
    press("Auch ältere Bilder prüfen");
    await settle();
    expect(api.checkSite.mock.calls[0][0]).toMatchObject({ history: true });
    expect(pageText()).toContain(
      "seit 01.05.2024 durchgehend erkennbar, auf dem Bild vom 01.05.2022 noch nicht.",
    );
    press("3 ältere Bilder");
    expect(pageText()).toContain("Landesluftbild, Aufnahme Datum unbekannt");
    expect(pageText()).toContain("Das Bild lässt keine Beurteilung zu");
  });

  it("can be added to the notes, below what stands there", async () => {
    await open({
      checkSite: async () => ({ current: check(null), history: [] }),
    });
    press("Auf Hagelschutz prüfen");
    await settle();
    press("In Notizen übernehmen");
    await settle();
    expect(stored().notes).toBe(
      [
        "Vorhandene Notiz",
        "",
        "Luftbild-Check (KI seher-1, Bild Datum unbekannt):",
        "Hagelnetz: erkennbar",
        "Überdachung: nicht erkennbar",
        "Parkhaus: unklar",
        "Netze im Norden.",
      ].join("\n"),
    );
    expect(screen.getByText("In die Notizen übernommen")).toBeTruthy();
  });

  it("leaves full notes alone and says so", async () => {
    useAppStore.setState({
      dealerships: [makeSite("a", { notes: "x".repeat(200_000) })],
    });
    await open({
      checkSite: async () => ({ current: check(null), history: [] }),
    });
    press("Auf Hagelschutz prüfen");
    await settle();
    press("In Notizen übernehmen");
    await settle();
    expect(stored().notes).toHaveLength(200_000);
    expect(
      screen.getByText("Die Notizen sind zu lang, um den Text aufzunehmen"),
    ).toBeTruthy();
  });

  it("gives a second opinion on the boundary without changing it", async () => {
    const before = stored().boundary;
    const { api } = await open({
      boundaryOpinion: async () => ({
        checkedAt: NOW,
        model: "seher-1",
        imageCapturedAt: null,
        imageLabel: "Landesluftbild",
        verdict: "tooSmall",
        note: "Der Hof im Süden fehlt.",
      }),
    });
    press("Zweitmeinung zur Grenze");
    await settle();
    expect(api.boundaryOpinion.mock.calls[0][0]).toMatchObject({
      siteId: "a",
      boundary: before,
    });
    expect(screen.getByText("Grenze vermutlich zu klein")).toBeTruthy();
    expect(screen.getByText("Der Hof im Süden fehlt.")).toBeTruthy();
    expect(stored().boundary).toBe(before);
    expect(stored().siteAnswers).toMatchObject([
      { question: "boundaryFits", value: "no" },
    ]);
  });

  it("offers no opinion on a boundary that is not there", async () => {
    useAppStore.setState({
      dealerships: [makeSite("a", { boundary: undefined })],
    });
    await open();
    expect(
      screen.queryByRole("button", { name: "Zweitmeinung zur Grenze" }),
    ).toBeNull();
  });

  it("shows why it failed and can be tried again", async () => {
    await open({
      checkSite: async () => {
        throw new Error("image too large");
      },
      boundaryOpinion: async () => {
        throw new Error("LLM_AUTH_FAILED");
      },
    });
    press("Auf Hagelschutz prüfen");
    await settle();
    expect(pageText(screen.getByRole("alert"))).toContain("image too large");
    expect(disabled("Auf Hagelschutz prüfen")).toBe(false);
    press("Zweitmeinung zur Grenze");
    await settle();
    expect(pageText()).not.toContain("image too large");
    expect(stored().siteAnswers).toBeUndefined();
  });
});

describe("the memo", () => {
  const open = (
    api: Partial<Window["api"]>,
  ): Promise<ReturnType<typeof renderDashboard>> =>
    show((d) => <EvidenceMemoSection d={d} />, api, /KI-Memo/);

  it("names the figures each sentence rests on and what was removed", async () => {
    await open({
      writeEvidenceMemo: async () =>
        ({
          sentences: [
            { text: "Der Bestand wurde gezählt.", facts: ["f1", "f99"] },
          ],
          removed: ["Es waren 7 Hallen."],
          model: "test-model",
        }) as never,
    });
    press("Memo mit Zahlenprüfung schreiben");
    await settle();
    expect(pageText()).toContain("Beleg: Fahrzeuge: 120");
    expect(pageText()).toContain("1 Satz entfernt, weil er eine Zahl nannte");
    press("In Notizen übernehmen");
    await settle();
    expect(stored().notes).toContain(
      "KI-Memo (test-model, Zahlen geprüft):\nDer Bestand wurde gezählt.",
    );
  });

  it("offers nothing to take over when no sentence passed the check", async () => {
    await open({
      writeEvidenceMemo: async () =>
        ({ sentences: [], removed: ["a", "b"] }) as never,
    });
    press("Memo mit Zahlenprüfung schreiben");
    await settle();
    expect(pageText()).toContain("Kein Satz hat die Zahlenprüfung bestanden.");
    expect(
      screen.queryByRole("button", { name: "In Bericht übernehmen" }),
    ).toBeNull();
  });

  it("can be cancelled, and a late answer is not shown", async () => {
    const answer = pending<never>();
    const { api } = await open({ writeEvidenceMemo: () => answer.promise });
    press("Memo mit Zahlenprüfung schreiben");
    await settle();
    press("Abbrechen");
    const { requestId } = api.writeEvidenceMemo.mock.calls[0][0];
    expect(api.cancelLlmRequest).toHaveBeenCalledWith(requestId);
    answer.resolve({
      sentences: [{ text: "Zu spät.", facts: [] }],
      removed: [],
    } as never);
    await settle();
    expect(pageText()).not.toContain("Zu spät.");
    expect(disabled("Memo mit Zahlenprüfung schreiben")).toBe(false);
  });

  it("says why it could not be written", async () => {
    await open({
      writeEvidenceMemo: async () => {
        throw new Error("model overloaded");
      },
    });
    press("Memo mit Zahlenprüfung schreiben");
    await settle();
    expect(pageText(screen.getByRole("alert"))).toContain("model overloaded");
  });
});

describe("the reply of the dealership", () => {
  const QUESTIONS: Question[] = [
    { id: "hailProtection", why: "always" },
    { id: "siteChanges", why: "oldImage", values: { year: 2020 } },
  ];
  const REPLY = "Wir haben Hagelnetze über allen Plätzen gespannt.";
  const open = (
    api: Partial<Window["api"]> = {},
    reply = REPLY,
  ): Promise<ReturnType<typeof renderDashboard>> =>
    show(
      (d) => (
        <QuestionnaireAnswersSection
          d={d}
          questions={QUESTIONS}
          reply={reply}
        />
      ),
      api,
    );
  const extracted: Window["api"]["extractQuestionnaireAnswers"] = async () => ({
    answers: [
      {
        questionId: "hailProtection",
        answer: "Netze auf allen Plätzen",
        quote: "Hagelnetze über allen Plätzen",
        states: [{ question: "hailNet", value: "yes" }],
      },
    ],
    model: "test-model",
  });

  it("is sorted to the questions, each answer with its quote", async () => {
    const { api } = await open({ extractQuestionnaireAnswers: extracted });
    press("Antworten zuordnen");
    await settle();
    const request = api.extractQuestionnaireAnswers.mock.calls[0][0];
    expect(request).toMatchObject({ siteId: "a", reply: REPLY });
    expect(request.questions[1].text).toContain("seit 2020 baulich");
    expect(screen.getByText("Netze auf allen Plätzen")).toBeTruthy();
    expect(screen.getByText("„Hagelnetze über allen Plätzen“")).toBeTruthy();
    press("In Notizen übernehmen");
    await settle();
    expect(stored().notes).toContain("von der KI test-model zugeordnet");
    expect(stored().notes).toContain(
      "Netze auf allen Plätzen („Hagelnetze über allen Plätzen“)",
    );
  });

  it("only proposes the site answer; accepting it makes it count", async () => {
    await open({ extractQuestionnaireAnswers: extracted });
    press("Antworten zuordnen");
    await settle();
    expect(stored().siteAnswers).toBeUndefined();
    expect(useAppStore.getState().proposals).toMatchObject([
      { siteId: "a", source: "ai", by: "test-model", status: "open" },
    ]);
    press("Übernehmen");
    await settle();
    expect(stored().siteAnswers).toMatchObject([
      { question: "hailNet", value: "yes", source: "dealer" },
    ]);
  });

  it("is not sent while it is too short", async () => {
    await open({}, "Ja, gibt es.");
    expect(disabled("Antworten zuordnen")).toBe(true);
  });

  it("may hold no answer at all", async () => {
    await open({
      extractQuestionnaireAnswers: async () => ({ answers: [] }),
    });
    press("Antworten zuordnen");
    await settle();
    expect(pageText()).toContain("keine belegbare Aussage");
    expect(useAppStore.getState().proposals).toEqual([]);
  });

  it("shows why it could not be sorted, and nothing after a cancel", async () => {
    const { api } = await open({
      extractQuestionnaireAnswers: async () => {
        throw new Error("model overloaded");
      },
    });
    press("Antworten zuordnen");
    await settle();
    expect(pageText(screen.getByRole("alert"))).toContain("model overloaded");
    const answer = pending<{ answers: [] }>();
    api.extractQuestionnaireAnswers.mockReturnValue(answer.promise);
    press("Antworten zuordnen");
    await settle();
    press("Abbrechen");
    answer.resolve({ answers: [] });
    await settle();
    expect(pageText()).not.toContain("keine belegbare Aussage");
  });

  it("is not sorted without an AI provider", async () => {
    await open({ getSettings: withoutAi });
    expect(
      screen.queryByRole("button", { name: "Antworten zuordnen" }),
    ).toBeNull();
  });
});

describe("the site questions of one site", () => {
  const NET = "Sind Hagelnetze über Stellflächen gespannt?";
  const model = (more: Partial<SiteAnswer> = {}): SiteAnswer => ({
    question: "hailNet",
    value: "yes",
    source: "model",
    engine: "openai",
    model: "entscheider",
    imageCapturedAt: "2026-05-01",
    at: NOW,
    ...more,
  });
  async function open(
    engine: "openai" | "llm" | "ollama" | null,
    api: Partial<Window["api"]> = {},
  ): Promise<ReturnType<typeof renderDashboard>> {
    useDecisionStore.setState({
      loaded: true,
      engine,
      model: "entscheider",
      local: engine === "ollama",
    });
    return show((d) => <SiteQuestionsSection d={d} />, api, /Standort-Fragen/);
  }
  const row = (): HTMLElement => screen.getByText(NET).closest("li")!;

  it("are answered by hand, and an answer can be taken back", async () => {
    await open(null, { getSettings: withoutAi });
    expect(pageText()).toContain("0 von 7 beantwortet");
    const field = (): HTMLElement =>
      screen.getByRole("combobox", { name: `Antwort auf: ${NET}` });
    choose(field(), "ja");
    await settle();
    expect(stored().siteAnswers).toMatchObject([
      { question: "hailNet", value: "yes", source: "underwriter" },
    ]);
    expect(pageText(row())).toContain("Underwriter, 02.01.2027");
    expect(pageText()).toContain("1 von 7 beantwortet");
    choose(field(), /keine Angabe/);
    await settle();
    expect(pageText(row())).toContain("Noch nicht beantwortet");
    // Without an engine the section explains how to set one up.
    expect(
      screen.getByText("KI-Assistent noch nicht eingerichtet"),
    ).toBeTruthy();
  });

  it("keep the dealer's statement apart from the underwriter's", async () => {
    await open(null);
    choose(screen.getByRole("combobox", { name: "Angaben von" }), /Händler/);
    choose(screen.getByRole("combobox", { name: `Antwort auf: ${NET}` }), "ja");
    await settle();
    expect(pageText(row())).toContain("laut Händler, 02.01.2027");
  });

  it("show the underwriter's answer above the model's", async () => {
    useAppStore.setState({
      dealerships: [
        makeSite("a", {
          siteAnswers: [
            model(),
            model({ value: "no", source: "underwriter", engine: undefined }),
          ],
        }),
      ],
    });
    await open(null);
    const text = pageText(row());
    expect(text.indexOf("Underwriter, 02.01.2027")).toBeLessThan(
      text.indexOf("OpenAI Decisions entscheider, Luftbild 01.05.2026: ja"),
    );
  });

  it("can be asked of the model, which answers from the image", async () => {
    const { api } = await open("openai", {
      answerSiteQuestions: async () =>
        ({
          answers: [model({ value: "unclear" })],
          imageUsable: false,
        }) as never,
    });
    expect(pageText()).toContain(
      "Das Luftbild wird an OpenAI Decisions gesendet (entscheider).",
    );
    press("Mit OpenAI Decisions prüfen");
    await settle();
    expect(api.answerSiteQuestions).toHaveBeenCalledWith({
      siteId: "a",
      lat: 51,
      lon: 13,
      boundary: stored().boundary,
    });
    expect(pageText(row())).toContain("Bildmodell: unklar");
    expect(pageText()).toContain("Das Luftbild lässt keine Beurteilung zu");
  });

  it("say where the image goes", async () => {
    await open("ollama");
    expect(pageText()).toContain(
      "Das Luftbild bleibt auf diesem Computer (entscheider).",
    );
  });

  it("show why the model could not answer", async () => {
    await open("llm", {
      answerSiteQuestions: async () => {
        throw new Error("no image input");
      },
    });
    press("Mit KI prüfen");
    await settle();
    expect(pageText(screen.getByRole("alert"))).toContain("no image input");
    expect(stored().siteAnswers).toBeUndefined();
  });

  it("let a confirmed sight of protection serve as an example", async () => {
    useAppStore.setState({
      dealerships: [
        makeSite("a", {
          detection: makeDetection(),
          siteAnswers: [model({ source: "underwriter" })],
        }),
      ],
    });
    const { api } = await open("openai");
    press("Als Beispielbild nutzen");
    await settle();
    expect(api.setSiteQuestionExample).toHaveBeenCalledWith(
      expect.objectContaining({ question: "hailNet", name: "Autohaus A" }),
    );
    expect(screen.getByText(/^Beispielbild gespeichert/)).toBeTruthy();
    api.setSiteQuestionExample.mockRejectedValue(new Error("no image"));
    press("Als Beispielbild nutzen");
    await settle();
    expect(screen.getByText("Speichern fehlgeschlagen")).toBeTruthy();
  });

  it("say when an answer cannot be saved", async () => {
    await open(null);
    useAppStore.setState({
      setSiteAnswer: async () => {
        throw new Error("disk full");
      },
    });
    choose(screen.getByRole("combobox", { name: `Antwort auf: ${NET}` }), "ja");
    await settle();
    expect(screen.getByText("Speichern fehlgeschlagen")).toBeTruthy();
  });
});
