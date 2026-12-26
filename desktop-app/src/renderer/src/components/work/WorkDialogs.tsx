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
  const only = useWorkDialogStore((s) => s.only);
  const show = useWorkDialogStore((s) => s.show);
  const close = useWorkDialogStore((s) => s.close);
  // A step of a goal leads back to the goal and its other steps.
  const done = only ? (): void => show("goal") : close;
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
      return <AddressDialog onClose={done} only={only} />;
    case "boundaries":
      return (
        <BoundarySheetDialog onClose={done} only={only} onOpenSite={openSite} />
      );
    case "proposals":
      return <ProposalsDialog onClose={close} />;
    case "dealers":
      return (
        <DealerCasesDialog onClose={done} only={only} onOpenSite={openSite} />
      );
    case "decisions":
      return (
        <DecisionDialog onClose={done} only={only} onOpenSite={openSite} />
      );
    case "comparison":
      return (
        <ComparisonView
          open
          onOpenChange={(next) => !next && close()}
          baselineId={baselineId}
        />
      );
    case "goal":
    case null:
      return null;
  }
}
