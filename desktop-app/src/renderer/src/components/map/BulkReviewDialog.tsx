import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { REVIEW_REASON_MAX_LENGTH } from "@shared/constants";
import type { ReviewStatus } from "@shared/types";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Label } from "@renderer/components/ui/label";
import { Textarea } from "@renderer/components/ui/textarea";

/**
 * Sets one review status for the selected sites, with an optional reason
 * that is stored with every one of them. The status is the underwriter's
 * own decision; the app never suggests it.
 */
export function BulkReviewDialog({
  status,
  count,
  onCancel,
  onConfirm,
}: Readonly<{
  /** The status to set; null keeps the dialog closed. */
  status: ReviewStatus | null;
  count: number;
  onCancel: () => void;
  onConfirm: (status: ReviewStatus, reason: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (status) setReason("");
  }, [status]);
  return (
    <Dialog open={status !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("workflow.bulk.reviewDialog.title")}</DialogTitle>
          <DialogDescription>
            {t("workflow.bulk.reviewDialog.description", {
              count,
              status: status ? t(`workflow.review.status.${status}`) : "",
            })}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1">
          <Label
            htmlFor="bulk-review-reason"
            className="text-xs font-normal text-muted-foreground"
          >
            {t("workflow.bulk.reviewDialog.reason")}
          </Label>
          <Textarea
            id="bulk-review-reason"
            value={reason}
            rows={3}
            maxLength={REVIEW_REASON_MAX_LENGTH}
            placeholder={t("workflow.review.reasonPlaceholder")}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
          <Button onClick={() => status && onConfirm(status, reason)}>
            {t("workflow.bulk.reviewDialog.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
