import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ClipboardCheck } from "lucide-react";
import {
  EDITOR_SHORT_NAME_MAX_LENGTH,
  REVIEW_REASON_MAX_LENGTH,
} from "@shared/constants";
import {
  REVIEW_STATUSES,
  type AnalyzedDealership,
  type ReviewStatus,
} from "@shared/types";
import { renewedAfterReview } from "@shared/renewal";
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import { Textarea } from "@renderer/components/ui/textarea";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import { notify } from "@renderer/lib/notify";
import { formatDateTime } from "@renderer/lib/format";
import { markAutosaved } from "@renderer/lib/autosave";
import {
  saveEditorShortName,
  useEditorShortName,
} from "@renderer/lib/editorShortName";
import { useAppStore } from "@renderer/store/appStore";

/**
 * The underwriter's own review decision for the site: open, write, write
 * with conditions, decline, with a reason and the editor's short name.
 * A record of a human decision for the underwriting file; the app never
 * sets or suggests it. Status saves on click, the reason on blur.
 */
export function ReviewDecisionSection({
  d,
}: {
  d: AnalyzedDealership;
}): React.JSX.Element {
  const { t } = useTranslation();
  const setReviewDecision = useAppStore((s) => s.setReviewDecision);
  const editor = useEditorShortName();
  const status = d.review?.status ?? "open";
  const renewedAt = renewedAfterReview(d);
  const [reason, setReason] = useState(d.review?.reason ?? "");
  useEffect(() => setReason(d.review?.reason ?? ""), [d.id, d.review?.reason]);

  async function save(next: ReviewStatus, text: string): Promise<void> {
    try {
      await setReviewDecision([d.id], next, text);
    } catch (error) {
      notify.failed(error, t("common.saveFailed"));
    }
  }

  return (
    <div className="space-y-2">
      <div className="space-y-0.5">
        <Label className="flex items-center gap-1.5 text-sm font-semibold">
          <ClipboardCheck className="size-3.5 text-muted-foreground" />
          {t("workflow.review.title")}
        </Label>
        <p className="text-xs text-muted-foreground">
          {t("workflow.review.hint")}
        </p>
      </div>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={status}
        aria-label={t("workflow.review.title")}
        onValueChange={(value) =>
          value && void save(value as ReviewStatus, reason)
        }
        className="flex-wrap justify-start"
      >
        {REVIEW_STATUSES.map((value) => (
          <ToggleGroupItem key={value} value={value} className="px-3">
            {t(`workflow.review.status.${value}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
        <div className="flex flex-col gap-1">
          <Label
            htmlFor={`review-reason-${d.id}`}
            className="text-xs font-normal text-muted-foreground"
          >
            {t("workflow.review.reason")}
          </Label>
          <Textarea
            id={`review-reason-${d.id}`}
            value={reason}
            rows={2}
            maxLength={REVIEW_REASON_MAX_LENGTH}
            placeholder={t("workflow.review.reasonPlaceholder")}
            onChange={(e) => setReason(e.target.value)}
            onBlur={() => {
              if (reason.trim() !== (d.review?.reason ?? ""))
                void save(status, reason);
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label
            htmlFor={`review-editor-${d.id}`}
            className="text-xs font-normal text-muted-foreground"
          >
            {t("workflow.review.editor")}
          </Label>
          <Input
            id={`review-editor-${d.id}`}
            key={editor ?? ""}
            defaultValue={editor ?? ""}
            maxLength={EDITOR_SHORT_NAME_MAX_LENGTH}
            placeholder={t("workflow.review.editorPlaceholder")}
            onBlur={(e) => {
              if (e.target.value.trim() === (editor ?? "")) return;
              saveEditorShortName(e.target.value)
                .then(async () => {
                  // Entered after the decision: it belongs to that too.
                  if (d.review) await save(status, d.review.reason ?? "");
                  markAutosaved();
                })
                .catch((error: unknown) =>
                  notify.failed(error, t("common.saveFailed")),
                );
            }}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {d.review
          ? t("workflow.review.decided", {
              date: formatDateTime(d.review.at),
              editor: d.review.editor ?? t("workflow.review.noEditor"),
            })
          : t("workflow.review.undecided")}
      </p>
      {renewedAt && (
        <p className="text-xs text-warning-foreground">
          {t("workflow.review.beforeRenewal", {
            date: formatDateTime(renewedAt),
          })}
        </p>
      )}
    </div>
  );
}
