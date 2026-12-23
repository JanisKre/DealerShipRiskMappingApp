import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ImagePlus,
  Loader2,
  NotebookPen,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import type { Question } from "@shared/dealer-questionnaire";
import {
  PHOTO_QUESTIONS,
  PHOTO_UNREADABLE,
  REPLY_PHOTOS_MAX,
  REPLY_PHOTO_MAX_BYTES,
  REPLY_PHOTO_TYPES,
  type PhotoFinding,
} from "@shared/reply-photos";
import type { AnalyzedDealership } from "@shared/types";
import { AiWaiting } from "@renderer/components/ai/AiWaiting";
import { LlmErrorMessage } from "@renderer/components/ai/LlmSetupNotice";
import {
  AI_REQUEST_CANCELLED,
  useCancellableAiRequest,
} from "@renderer/components/ai/useCancellableAiRequest";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { notify } from "@renderer/lib/notify";
import { useLlmReady } from "@renderer/lib/useLlmReady";
import { useAppendNote } from "./useAppendNote";

interface Photo {
  name: string;
  /** Data URL: shown as the thumbnail and handed to the main process. */
  url: string;
}

function readPhoto(file: File): Promise<Photo> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({ name: file.name, url: String(reader.result) });
    reader.onerror = () => reject(reader.error ?? new Error(file.name));
    reader.readAsDataURL(file);
  });
}

/**
 * Photos the dealership sent along; the AI says per photo what it shows
 * about hail protection, covered spaces and changes. Each finding stands
 * next to its photo, so the underwriter can compare. Rendered only with a
 * model that reads images.
 */
export function ReplyPhotosSection({
  d,
  questions,
}: Readonly<{
  d: AnalyzedDealership;
  questions: Question[];
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const vision = useLlmReady("vision");
  const json = useLlmReady("json");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [result, setResult] = useState<{
    findings: PhotoFinding[];
    model?: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { busy, run, cancel } = useCancellableAiRequest();
  const fileRef = useRef<HTMLInputElement>(null);
  const appendNote = useAppendNote(d);

  if (!vision || !json) return null;

  const questionText = (id: Question["id"]): string =>
    t(
      `questionnaire.q.${id}`,
      questions.find((q) => q.id === id)?.values ?? {},
    );

  async function add(files: File[]): Promise<void> {
    const usable = files.filter(
      (f) =>
        (REPLY_PHOTO_TYPES as readonly string[]).includes(f.type) &&
        f.size <= REPLY_PHOTO_MAX_BYTES,
    );
    if (usable.length < files.length)
      notify.error(t("questionnaire.photos.unusable"));
    const room = REPLY_PHOTOS_MAX - photos.length;
    if (usable.length > room)
      notify.error(
        t("questionnaire.photos.tooMany", { max: REPLY_PHOTOS_MAX }),
      );
    try {
      const added = await Promise.all(usable.slice(0, room).map(readPhoto));
      if (added.length === 0) return;
      setPhotos((list) => [...list, ...added].slice(0, REPLY_PHOTOS_MAX));
      setResult(null);
      setError(null);
    } catch {
      notify.error(t("questionnaire.photos.unusable"));
    }
  }

  function remove(index: number): void {
    setPhotos((list) => list.filter((_, i) => i !== index));
    // The findings name photos by number.
    setResult(null);
  }

  async function read(): Promise<void> {
    setError(null);
    try {
      const answer = await run((requestId) =>
        window.api.readReplyPhotos({
          siteId: d.id,
          questions: questions
            .filter((q) =>
              (PHOTO_QUESTIONS as readonly string[]).includes(q.id),
            )
            .map((q) => ({ id: q.id, text: questionText(q.id) })),
          photos: photos.map((p) => p.url),
          requestId,
        }),
      );
      if (answer !== AI_REQUEST_CANCELLED) setResult(answer);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(
        message.includes(PHOTO_UNREADABLE)
          ? t("questionnaire.photos.unusable")
          : message,
      );
    }
  }

  const noteText = (findings: PhotoFinding[]): string =>
    [
      t("questionnaire.photos.noteHeading", { model: result?.model ?? "–" }),
      ...findings.map(
        (f) =>
          `- ${photos[f.photo - 1]?.name ?? f.photo}: ${f.answer} (${f.visible}${f.certain ? "" : `; ${t("questionnaire.photos.uncertain")}`})`,
      ),
    ].join("\n");

  return (
    <div className="space-y-2 border-t pt-3">
      <p className="text-xs text-muted-foreground">
        {t("questionnaire.photos.description")}
      </p>
      {photos.length > 0 && (
        <ul className="space-y-2">
          {photos.map((photo, i) => (
            <li key={`${i}-${photo.name}`} className="flex items-start gap-3">
              <img
                src={photo.url}
                alt={t("questionnaire.photos.photo", { number: i + 1 })}
                className="h-20 w-28 shrink-0 rounded-md border object-cover"
              />
              <div className="min-w-0 flex-1 space-y-1 text-sm">
                <p className="truncate text-xs text-muted-foreground">
                  {t("questionnaire.photos.photo", { number: i + 1 })} ·{" "}
                  {photo.name}
                </p>
                {result?.findings
                  .filter((f) => f.photo === i + 1)
                  .map((f) => (
                    <div key={f.questionId}>
                      <p>
                        {f.answer}{" "}
                        {!f.certain && (
                          <Badge variant="secondary">
                            {t("questionnaire.photos.uncertain")}
                          </Badge>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {t("questionnaire.photos.visible", {
                          visible: f.visible,
                        })}
                      </p>
                    </div>
                  ))}
                {result && !result.findings.some((f) => f.photo === i + 1) && (
                  <p className="text-xs text-muted-foreground">
                    {t("questionnaire.photos.nothing")}
                  </p>
                )}
              </div>
              <HintButton
                variant="ghost"
                size="icon-xs"
                disabled={busy}
                aria-label={t("questionnaire.photos.remove", {
                  number: i + 1,
                })}
                onClick={() => remove(i)}
              >
                <X />
              </HintButton>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={fileRef}
        type="file"
        multiple
        accept={REPLY_PHOTO_TYPES.join(",")}
        className="hidden"
        aria-label={t("questionnaire.photos.add")}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length > 0) void add(files);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy || photos.length >= REPLY_PHOTOS_MAX}
          onClick={() => fileRef.current?.click()}
        >
          <ImagePlus /> {t("questionnaire.photos.add")}
        </Button>
        {photos.length > 0 && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void read()}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
            {t("questionnaire.photos.read")}
          </Button>
        )}
        {busy && (
          <Button size="sm" variant="ghost" onClick={cancel}>
            <Square /> {t("common.cancel")}
          </Button>
        )}
        {busy && <AiWaiting />}
      </div>
      {error && <LlmErrorMessage error={error} />}
      {result && result.findings.length > 0 && (
        <>
          <p className="text-xs text-muted-foreground">
            {t("questionnaire.photos.disclaimer")}
          </p>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => appendNote(noteText(result.findings))}
          >
            <NotebookPen /> {t("aiInsight.addToNotes")}
          </Button>
        </>
      )}
    </div>
  );
}
