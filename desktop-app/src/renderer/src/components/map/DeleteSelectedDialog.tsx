import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";

/** Names listed in the confirmation before "and N more". */
const NAMES_SHOWN = 5;

/** Confirmation dialog for permanently removing locations (list selection or one marker). */
export function DeleteSelectedDialog({
  open,
  count,
  name,
  names = [],
  onOpenChange,
  onConfirm,
}: Readonly<{
  open: boolean;
  count: number;
  /** Single location by name (map context menu) instead of a count. */
  name?: string;
  /** The selected locations, named in the confirmation (SEL-01). */
  names?: readonly string[];
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {name
              ? t("map.page.deleteConfirmTitle")
              : t("map.locationsPanel.deleteSelectedConfirmTitle")}
          </DialogTitle>
          <DialogDescription>
            {name
              ? t("map.page.deleteConfirmDescription", { name })
              : t("map.locationsPanel.deleteSelectedConfirmDescription", {
                  count,
                })}
          </DialogDescription>
        </DialogHeader>
        {!name && names.length > 0 && (
          <ul className="list-disc space-y-0.5 pl-5 text-sm">
            {names.slice(0, NAMES_SHOWN).map((n, i) => (
              <li key={`${n}-${i}`} className="break-words">
                {n}
              </li>
            ))}
            {names.length > NAMES_SHOWN && (
              <li className="list-none text-muted-foreground">
                {t("map.locationsPanel.andMore", {
                  count: names.length - NAMES_SHOWN,
                })}
              </li>
            )}
          </ul>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button variant="destructive" onClick={onConfirm}>
            <Trash2 />
            {t("map.page.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
