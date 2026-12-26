import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { notify } from "@renderer/lib/notify";
import { isoDate, num } from "@renderer/lib/format";
import {
  Copy,
  FileCheck,
  Loader2,
  NotebookPen,
  ScanSearch,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import {
  commentaryFromMemo,
  aiCommentaryStatus,
} from "@shared/report-commentary";
import {
  AI_REQUEST_CANCELLED,
  useCancellableAiRequest,
} from "@renderer/components/ai/useCancellableAiRequest";
import type { AnalyzedDealership } from "@shared/types";
import {
  challengeAssumptions,
  challengeFacts,
} from "@shared/assumption-challenge";
import {
  memoFacts,
  type EvidenceMemo,
  type MemoFact,
} from "@shared/evidence-memo";
import {
  answerFromBoundaryOpinion,
  answersFromSiteCheck,
  featuresSince,
  type BoundaryOpinion,
  type SiteCheck,
  type SiteCheckResult,
} from "@shared/site-check";
import type { QuestionnaireAnswer } from "@shared/questionnaire-answers";
import { proposalBasis, type Proposal } from "@shared/proposals";
import type { Question } from "@shared/dealer-questionnaire";
import { AiWaiting } from "@renderer/components/ai/AiWaiting";
import { AiExplanation } from "@renderer/components/ai/AiExplanation";
import { LlmErrorMessage } from "@renderer/components/ai/LlmSetupNotice";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { ProposalList } from "@renderer/components/work/ProposalList";
import { useLlmReady } from "@renderer/lib/useLlmReady";
import { useAppStore } from "@renderer/store/appStore";
import { Disclosure } from "./detail/shared";
import { useAppendNote } from "./useAppendNote";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// --- Weakest assumptions ("Advocatus Diaboli") --------------------------------

/**
 * The weakest assumptions behind this location's result, found by fixed
 * rules. With an AI provider the same points can be worded as a
 * counter-argument; no figure comes from the model.
 */
export function ChallengeSection({
  d,
}: Readonly<{ d: AnalyzedDealership }>): React.JSX.Element {
  const { t } = useTranslation();
  const parameters = useAppStore((s) => s.parameters);
  const challenges = useMemo(
    () => challengeAssumptions(d, parameters),
    [d, parameters],
  );
  return (
    <Disclosure
      title={t("challenge.title")}
      summary={t("challenge.count", { count: challenges.length })}
    >
      <div className="space-y-2 text-sm">
        <p className="text-xs text-muted-foreground">
          {t("challenge.description")}
        </p>
        <ul className="space-y-1.5">
          {challenges.map((c) => (
            <li key={c.kind} className="flex items-start gap-2">
              <Badge
                variant={c.severity === 3 ? "destructive" : "secondary"}
                className="mt-0.5 shrink-0"
              >
                {t(`challenge.severity.${c.severity}`)}
              </Badge>
              <span>
                {t(`challenge.kind.${c.kind}`, c.values ?? {})}
                <span className="block text-xs text-muted-foreground">
                  {t(`challenge.effect.${c.effect}`)}
                </span>
              </span>
            </li>
          ))}
        </ul>
        <AiExplanation
          topic="challenge"
          siteId={d.id}
          facts={
            challenges.length > 0 ? challengeFacts(d.name, challenges) : null
          }
          label={t("challenge.argue")}
        />
      </div>
    </Disclosure>
  );
}

// --- Evidence memo -------------------------------------------------------------

function factLabel(t: TFunction, fact: MemoFact): string {
  const value =
    typeof fact.value === "number" ? num(fact.value, 3) : fact.value;
  return `${t(`evidenceMemo.fact.${fact.key}`)}: ${value}`;
}

/**
 * AI note in which every figure was checked against the app's facts;
 * sentences with any other number are removed before display. Rendered only
 * with an AI provider: the facts themselves are in the dialog above.
 */
export function EvidenceMemoSection({
  d,
}: Readonly<{ d: AnalyzedDealership }>): React.JSX.Element | null {
  const { t } = useTranslation();
  const ready = useLlmReady("json");
  const parameters = useAppStore((s) => s.parameters);
  const facts = useMemo(() => memoFacts(d), [d]);
  const [memo, setMemo] = useState<
    | (EvidenceMemo & { model?: string; promptId?: string; writtenAt: string })
    | null
  >(null);
  const { busy, run, cancel } = useCancellableAiRequest();
  const [error, setError] = useState<string | null>(null);
  const appendNote = useAppendNote(d);
  const setAiCommentary = useAppStore((s) => s.setAiCommentary);
  const stored = d.aiCommentary;
  const storedStatus = aiCommentaryStatus(d);

  // A memo describes one result: clear it when the location changes.
  useEffect(() => {
    setMemo(null);
    setError(null);
  }, [d.id, d.risk]);

  // A commentary in the report stays visible (and removable) without AI.
  if (!d.risk || (!ready && !stored)) return null;

  async function write(): Promise<void> {
    setError(null);
    try {
      const writtenAt = new Date().toISOString();
      const result = await run((requestId) =>
        window.api.writeEvidenceMemo({ dealership: d, parameters, requestId }),
      );
      if (result !== AI_REQUEST_CANCELLED) setMemo({ ...result, writtenAt });
    } catch (err) {
      setError(errorText(err));
    }
  }

  function takeIntoReport(): void {
    if (!memo) return;
    const commentary = commentaryFromMemo(d, memo, memo.writtenAt);
    if (!commentary) return;
    void setAiCommentary(d.id, commentary)
      .then(() => notify.success(t("reportCommentary.taken")))
      .catch((err: unknown) => notify.failed(err, t("common.saveFailed")));
  }

  function removeFromReport(): void {
    void setAiCommentary(d.id, null)
      .then(() => notify.success(t("reportCommentary.removed")))
      .catch((err: unknown) => notify.failed(err, t("common.saveFailed")));
  }

  const byId = new Map(facts.map((f) => [f.id, f]));
  const text = memo?.sentences.map((s) => s.text).join(" ") ?? "";

  return (
    <Disclosure
      title={t("dashboard.detailDialog.aiMemoGroup")}
      summary={t("aiInsight.optional")}
    >
      <div className="space-y-2 text-sm">
        {stored && (
          <div className="space-y-1 rounded-md border p-3">
            <p className="flex flex-wrap items-center gap-2 font-medium">
              <FileCheck className="size-4" aria-hidden="true" />
              {t("reportCommentary.inReport")}
              {storedStatus === "outdated" && (
                <Badge variant="secondary">
                  {t("reportCommentary.outdated")}
                </Badge>
              )}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("reportCommentary.meta", {
                model: stored.model,
                promptId: stored.promptId,
                written: isoDate(stored.createdAt),
                approved: isoDate(stored.approvedAt),
              })}
            </p>
            {storedStatus === "outdated" && (
              <p className="text-xs text-muted-foreground">
                {t("reportCommentary.outdatedHint")}
              </p>
            )}
            <Button size="sm" variant="ghost" onClick={removeFromReport}>
              <X /> {t("reportCommentary.remove")}
            </Button>
          </div>
        )}
        {ready && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={write}>
              {busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
              {t("evidenceMemo.write")}
            </Button>
            {busy && (
              <Button size="sm" variant="ghost" onClick={cancel}>
                <Square /> {t("common.cancel")}
              </Button>
            )}
            {busy && <AiWaiting />}
          </div>
        )}
        {ready && (
          <p className="text-xs text-muted-foreground">
            {t("evidenceMemo.hint")}
          </p>
        )}
        {error && <LlmErrorMessage error={error} />}
        {memo && (
          <div className="space-y-2 rounded-md border bg-muted/40 p-3">
            {memo.sentences.length === 0 ? (
              <p>{t("evidenceMemo.nothingLeft")}</p>
            ) : (
              <ul className="space-y-2">
                {memo.sentences.map((sentence, i) => (
                  <li key={i}>
                    {sentence.text}
                    {sentence.facts.length > 0 && (
                      <span className="block text-xs text-muted-foreground">
                        {t("evidenceMemo.basedOn")}{" "}
                        {sentence.facts
                          .map((id) => byId.get(id))
                          .filter((f): f is MemoFact => f != null)
                          .map((f) => factLabel(t, f))
                          .join(" · ")}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {memo.removed.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {t("evidenceMemo.removed", { count: memo.removed.length })}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {t("evidenceMemo.disclaimer")}
            </p>
            {text && (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void notify.copy(text, t("aiInsight.copied"))}
                >
                  <Copy /> {t("aiInsight.copy")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    appendNote(
                      `${t("evidenceMemo.noteHeading", { model: memo.model ?? "–" })}\n${text}`,
                    )
                  }
                >
                  <NotebookPen /> {t("aiInsight.addToNotes")}
                </Button>
                {/* Explicit approval: only then does the site report
                    carry the text, labelled as AI-generated. */}
                <Button size="sm" variant="outline" onClick={takeIntoReport}>
                  <FileCheck /> {t("reportCommentary.take")}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </Disclosure>
  );
}

// --- Aerial image check (vision) -----------------------------------------------

function CheckRow({
  check,
}: Readonly<{ check: SiteCheck }>): React.JSX.Element {
  const { t } = useTranslation();
  const f = check.findings;
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">
        {t("siteCheck.image", {
          label: check.imageLabel,
          date: check.imageCapturedAt
            ? isoDate(check.imageCapturedAt)
            : t("siteCheck.dateUnknown"),
        })}
      </p>
      {f.imageUsable ? (
        <div className="flex flex-wrap gap-1.5">
          {(["hailNet", "canopy", "parkingStructure"] as const).map((key) => (
            <Badge key={key} variant={f[key] === "yes" ? "default" : "outline"}>
              {t(`siteCheck.feature.${key}`)}: {t(`siteCheck.seen.${f[key]}`)}
            </Badge>
          ))}
          <Badge variant="outline">
            {t("siteCheck.openAir")}: {t(`siteCheck.share.${f.openAirShare}`)}
          </Badge>
        </div>
      ) : (
        <p>{t("siteCheck.unusable")}</p>
      )}
      {f.note && <p>{f.note}</p>}
    </div>
  );
}

/**
 * Optional AI look at the aerial image: visible hail protection, and a
 * second opinion on the lot boundary. Observations only; the vehicle count,
 * the boundary and the hail EAL stay as they are. Rendered only with an AI
 * provider.
 */
export function SiteCheckSection({
  d,
}: Readonly<{ d: AnalyzedDealership }>): React.JSX.Element | null {
  const { t } = useTranslation();
  const ready = useLlmReady("vision");
  const [result, setResult] = useState<SiteCheckResult | null>(null);
  const [opinion, setOpinion] = useState<BoundaryOpinion | null>(null);
  const [busy, setBusy] = useState<"check" | "history" | "boundary" | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const appendNote = useAppendNote(d);
  const recordSiteAnswers = useAppStore((s) => s.recordSiteAnswers);

  useEffect(() => {
    setResult(null);
    setOpinion(null);
    setError(null);
  }, [d.id, d.boundary]);

  if (!ready) return null;

  async function run(history: boolean): Promise<void> {
    setBusy(history ? "history" : "check");
    setError(null);
    try {
      const checked = await window.api.checkSite({
        siteId: d.id,
        lat: d.lat,
        lon: d.lon,
        boundary: d.boundary,
        history,
      });
      setResult(checked);
      // The findings also answer the site questions (checklist above).
      await recordSiteAnswers(d.id, answersFromSiteCheck(checked.current));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function askBoundary(): Promise<void> {
    if (!d.boundary) return;
    setBusy("boundary");
    setError(null);
    try {
      const answer = await window.api.boundaryOpinion({
        siteId: d.id,
        lat: d.lat,
        lon: d.lon,
        boundary: d.boundary,
      });
      setOpinion(answer);
      // The verdict answers "does the boundary fit?"; a "no" is a review point.
      await recordSiteAnswers(d.id, [answerFromBoundaryOpinion(answer)]);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  const since = result ? featuresSince(result) : [];
  function noteText(r: SiteCheckResult): string {
    const f = r.current.findings;
    return [
      t("siteCheck.noteHeading", {
        date: r.current.imageCapturedAt
          ? isoDate(r.current.imageCapturedAt)
          : t("siteCheck.dateUnknown"),
        model: r.current.model,
      }),
      ...(["hailNet", "canopy", "parkingStructure"] as const).map(
        (key) =>
          `${t(`siteCheck.feature.${key}`)}: ${t(`siteCheck.seen.${f[key]}`)}`,
      ),
      f.note,
    ]
      .filter(Boolean)
      .join("\n");
  }

  return (
    <Disclosure title={t("siteCheck.title")} summary={t("aiInsight.optional")}>
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted-foreground">
          {t("siteCheck.description")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() => void run(false)}
          >
            {busy === "check" ? (
              <Loader2 className="animate-spin" />
            ) : (
              <ScanSearch />
            )}
            {t("siteCheck.run")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() => void run(true)}
          >
            {busy === "history" && <Loader2 className="animate-spin" />}
            {t("siteCheck.runHistory")}
          </Button>
          {d.boundary && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() => void askBoundary()}
            >
              {busy === "boundary" && <Loader2 className="animate-spin" />}
              {t("siteCheck.boundaryOpinion")}
            </Button>
          )}
        </div>
        {error && <LlmErrorMessage error={error} />}

        {result && (
          <div className="space-y-3 rounded-md border bg-muted/40 p-3">
            <CheckRow check={result.current} />
            {since.map((s) => (
              <p key={s.feature}>
                {s.absentOn
                  ? t("siteCheck.sinceBetween", {
                      feature: t(`siteCheck.feature.${s.feature}`),
                      since: s.seenSince
                        ? isoDate(s.seenSince)
                        : t("siteCheck.dateUnknown"),
                      absent: isoDate(s.absentOn),
                    })
                  : t("siteCheck.sinceAtLeast", {
                      feature: t(`siteCheck.feature.${s.feature}`),
                      since: s.seenSince
                        ? isoDate(s.seenSince)
                        : t("siteCheck.dateUnknown"),
                    })}
              </p>
            ))}
            {result.history.length > 0 && (
              <Disclosure
                title={t("siteCheck.olderImages", {
                  count: result.history.length,
                })}
                className="bg-background"
              >
                <div className="space-y-2">
                  {result.history.map((check) => (
                    <CheckRow
                      key={`${check.imageLabel}-${check.imageCapturedAt}`}
                      check={check}
                    />
                  ))}
                </div>
              </Disclosure>
            )}
            <p className="text-xs text-muted-foreground">
              {t("siteCheck.disclaimer", { model: result.current.model })}
            </p>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => appendNote(noteText(result))}
            >
              <NotebookPen /> {t("aiInsight.addToNotes")}
            </Button>
          </div>
        )}

        {opinion && (
          <div className="space-y-1 rounded-md border bg-muted/40 p-3">
            <p>
              <Badge
                variant={
                  opinion.verdict === "plausible" ? "outline" : "secondary"
                }
              >
                {t(`siteCheck.verdict.${opinion.verdict}`)}
              </Badge>
            </p>
            {opinion.note && <p>{opinion.note}</p>}
            <p className="text-xs text-muted-foreground">
              {t("siteCheck.boundaryDisclaimer", { model: opinion.model })}
            </p>
          </div>
        )}
      </div>
    </Disclosure>
  );
}

// --- Dealership reply → answers -----------------------------------------------

/**
 * The AI assigns passages of the dealership's reply to the questions asked.
 * Only answers whose quote is literally in the reply are shown. What they say
 * about a site question becomes a proposal the user accepts one by one.
 * Rendered only with an AI provider; the reply field stands above it.
 */
export function QuestionnaireAnswersSection({
  d,
  questions,
  reply,
}: Readonly<{
  d: AnalyzedDealership;
  questions: Question[];
  reply: string;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const ready = useLlmReady("json");
  const [answers, setAnswers] = useState<QuestionnaireAnswer[] | null>(null);
  /** The model that assigned the answers, named in the note. */
  const [answersModel, setAnswersModel] = useState<string | null>(null);
  const { busy, run, cancel } = useCancellableAiRequest();
  const [error, setError] = useState<string | null>(null);
  const appendNote = useAppendNote(d);
  const addProposals = useAppStore((s) => s.addProposals);
  const allProposals = useAppStore((s) => s.proposals);
  const proposals = allProposals.filter(
    (p) => p.siteId === d.id && p.change.kind === "dealerAnswer",
  );
  // The sorting belongs to the reply it was made from.
  useEffect(() => setAnswers(null), [reply]);

  if (!ready) return null;

  async function extract(): Promise<void> {
    setError(null);
    try {
      const result = await run((requestId) =>
        window.api.extractQuestionnaireAnswers({
          siteId: d.id,
          questions: questions.map((q) => ({
            id: q.id,
            text: t(`questionnaire.q.${q.id}`, q.values ?? {}),
          })),
          reply,
          requestId,
        }),
      );
      if (result === AI_REQUEST_CANCELLED) return;
      setAnswers(result.answers);
      setAnswersModel(result.model ?? null);
      await addProposals(proposalsFrom(d, result.answers, result.model));
    } catch (err) {
      setError(errorText(err));
    }
  }

  const noteText = (list: QuestionnaireAnswer[]): string =>
    [
      t("questionnaire.answers.noteHeading", { model: answersModel ?? "–" }),
      ...list.map(
        (a) =>
          `- ${t(`questionnaire.q.${a.questionId}`, questions.find((q) => q.id === a.questionId)?.values ?? {})}\n  ${a.answer} („${a.quote}“)`,
      ),
    ].join("\n");

  return (
    <div className="space-y-2 border-t pt-3">
      <p className="text-xs text-muted-foreground">
        {t("questionnaire.answers.description")}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy || reply.trim().length < 20}
          onClick={() => void extract()}
        >
          {busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
          {t("questionnaire.answers.extract")}
        </Button>
        {busy && (
          <Button size="sm" variant="ghost" onClick={cancel}>
            <Square /> {t("common.cancel")}
          </Button>
        )}
        {busy && <AiWaiting />}
      </div>
      {error && <LlmErrorMessage error={error} />}
      {answers && answers.length === 0 && (
        <p className="text-sm">{t("questionnaire.answers.none")}</p>
      )}
      {answers && answers.length > 0 && (
        <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm">
          <ul className="space-y-2">
            {answers.map((a) => (
              <li key={a.questionId}>
                <span className="block text-xs text-muted-foreground">
                  {t(
                    `questionnaire.q.${a.questionId}`,
                    questions.find((q) => q.id === a.questionId)?.values ?? {},
                  )}
                </span>
                {a.answer}
                <span className="block text-xs italic text-muted-foreground">
                  „{a.quote}“
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            {t("questionnaire.answers.disclaimer")}
          </p>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => appendNote(noteText(answers))}
          >
            <NotebookPen /> {t("aiInsight.addToNotes")}
          </Button>
        </div>
      )}
      {proposals.length > 0 && <ProposalList proposals={proposals} />}
    </div>
  );
}

/** What the answers say about site questions, as proposals. */
function proposalsFrom(
  d: AnalyzedDealership,
  answers: QuestionnaireAnswer[],
  model: string | undefined,
): Proposal[] {
  return answers.flatMap((a) =>
    (a.states ?? []).map(({ question, value }) => {
      const change = {
        kind: "dealerAnswer" as const,
        question,
        value,
        quote: a.quote,
      };
      return {
        id: crypto.randomUUID(),
        siteId: d.id,
        at: new Date().toISOString(),
        source: "ai" as const,
        ...(model ? { by: model } : {}),
        change,
        reason: "reply",
        basis: proposalBasis(change, d),
        status: "open" as const,
      };
    }),
  );
}
