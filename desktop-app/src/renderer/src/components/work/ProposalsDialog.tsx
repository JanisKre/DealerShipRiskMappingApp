import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { useAppStore } from "@renderer/store/appStore";
import { ProposalList } from "./ProposalList";

/** Every proposed change of the portfolio, whoever proposed it. */
export function ProposalsDialog({
  onClose,
}: Readonly<{ onClose: () => void }>): React.JSX.Element {
  const { t } = useTranslation();
  const proposals = useAppStore((s) => s.proposals);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("work.proposal.title")}</DialogTitle>
          <DialogDescription>
            {t("work.proposal.description")}
          </DialogDescription>
        </DialogHeader>
        <ProposalList
          proposals={proposals}
          empty={t("work.proposal.noneOpen")}
        />
      </DialogContent>
    </Dialog>
  );
}
