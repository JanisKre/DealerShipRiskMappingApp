import { useNavigate } from "react-router-dom";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import { useWorkDialogStore } from "@renderer/store/workDialogStore";
import { AddressDialog } from "./AddressDialog";
import { BoundarySheetDialog } from "./BoundarySheetDialog";
import { ComparisonView } from "@renderer/components/dashboard/ComparisonView";
import { DecisionDialog } from "./DecisionDialog";
import { DealerCasesDialog } from "./DealerCasesDialog";
import { ProposalsDialog } from "./ProposalsDialog";

/** The work dialogs, reachable from every page (store/workDialogStore.ts). */
export function WorkDialogs(): React.JSX.Element | null {
  const open = useWorkDialogStore((s) => s.open);
  const baselineId = useWorkDialogStore((s) => s.baselineId);
  const close = useWorkDialogStore((s) => s.close);
  const navigate = useNavigate();

  /** The location on the map with its detail open: where it is corrected. */
  function openSite(id: string): void {
    close();
    void navigate("/");
    useAppStore.getState().select(id);
    useMapStore.getState().openDetailDialog(id);
  }

  switch (open) {
    case "addresses":
      return <AddressDialog onClose={close} />;
    case "boundaries":
      return <BoundarySheetDialog onClose={close} onOpenSite={openSite} />;
    case "proposals":
      return <ProposalsDialog onClose={close} />;
    case "dealers":
      return <DealerCasesDialog onClose={close} onOpenSite={openSite} />;
    case "decisions":
      return <DecisionDialog onClose={close} onOpenSite={openSite} />;
    case "comparison":
      return (
        <ComparisonView
          open
          onOpenChange={(next) => !next && close()}
          baselineId={baselineId}
        />
      );
    case null:
      return null;
  }
}
