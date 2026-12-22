import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Sparkles } from "lucide-react";
import type { AnalyzedDealership, Dashboard } from "@shared/types";
import { A2uiSurfaceView } from "./A2uiSurfaceView";
import type { A2uiSurface } from "@shared/a2ui";
import { dashboardDisplayName } from "./templateLabels";
import { dropComponent, shiftComponent } from "@shared/a2ui-layout";

/** "Erstellt aus „…“", plus the latest change when there was one. */
function requestLine(t: TFunction, prompt: string): string {
  const requests = prompt.split("\n").filter((line) => line.trim());
  // The app's own starter template, built without an AI request.
  if (requests.length === 0) return t("a2ui.builtFromTemplate");
  const first = requests[0] ?? "";
  const last = requests[requests.length - 1] ?? "";
  return requests.length > 1
    ? t("a2ui.builtFromChanged", { first, last })
    : t("a2ui.builtFrom", { prompt: first });
}

/**
 * A saved AI dashboard (or the app's starter template): the request it was
 * built from, its surface over the filtered sites, and where it came from.
 * Moving a component is handed to `onArrange` (null: the move is refused).
 */
export function DashboardSurfaceSection({
  dashboard,
  surface,
  building,
  dealerships,
  narrowed,
  onOpenLocation,
  onArrange,
}: Readonly<{
  dashboard: Dashboard;
  /** The surface as shown (the template localized). */
  surface: A2uiSurface;
  building: boolean;
  dealerships: AnalyzedDealership[];
  /** `dealerships` is what the dashboard filter leaves of the portfolio. */
  narrowed: boolean;
  onOpenLocation: (id: string) => void;
  onArrange: (next: A2uiSurface | null) => void;
}>): React.JSX.Element {
  const { t, i18n } = useTranslation();
  return (
    <section
      aria-label={dashboardDisplayName(dashboard.name, i18n, t)}
      className={
        building
          ? "space-y-4 opacity-60 transition-opacity"
          : "space-y-4 transition-opacity"
      }
    >
      <p className="line-clamp-2 text-xs text-muted-foreground">
        <Sparkles className="mr-1 inline size-3.5 text-primary" />
        {requestLine(t, dashboard.prompt)}
      </p>
      <A2uiSurfaceView
        surface={surface}
        dealerships={dealerships}
        narrowed={narrowed}
        onOpenLocation={onOpenLocation}
        onMove={
          building
            ? undefined
            : (dragged, target) =>
                onArrange(dropComponent(dashboard.surface, dragged, target))
        }
        onShift={
          building
            ? undefined
            : (id, step) =>
                onArrange(shiftComponent(dashboard.surface, id, step))
        }
      />
      <p className="text-xs text-muted-foreground">
        {dashboard.prompt.trim()
          ? t("a2ui.provenance")
          : t("a2ui.provenanceTemplate")}
      </p>
    </section>
  );
}
