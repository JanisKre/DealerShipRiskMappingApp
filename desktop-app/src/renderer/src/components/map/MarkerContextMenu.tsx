import { useTranslation } from "react-i18next";
import { Info, RefreshCw, Trash2 } from "lucide-react";
import type { AnalyzedDealership } from "@shared/types";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";

export interface ContextMenuState {
  dealership: AnalyzedDealership;
  x: number;
  y: number;
}

/**
 * Right-click menu of a marker: details, reanalyze or delete. The app's
 * DropdownMenu, opened at the click point by an invisible anchor there;
 * Radix keeps it inside the window, moves the focus into it, and closes it
 * on Escape or a click elsewhere.
 */
export function MarkerContextMenu({
  state,
  onClose,
  onDetails,
  onReanalyze,
  onDelete,
}: Readonly<{
  state: ContextMenuState;
  onClose: () => void;
  onDetails: (id: string) => void;
  onReanalyze: (id: string) => void;
  onDelete: (id: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const { dealership } = state;
  return (
    <DropdownMenu
      open
      modal={false}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden
          tabIndex={-1}
          className="pointer-events-none fixed size-0"
          style={{ left: state.x, top: state.y }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={2}
        className="min-w-40 max-w-64"
        aria-label={dealership.name}
      >
        <DropdownMenuLabel className="truncate text-xs font-medium text-muted-foreground">
          {dealership.name}
        </DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => onDetails(dealership.id)}>
          <Info className="size-4" />
          {t("map.page.details")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onReanalyze(dealership.id)}>
          <RefreshCw className="size-4" />
          {t("map.page.reanalyze")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-destructive focus:bg-destructive/10 focus:text-destructive"
          onSelect={() => onDelete(dealership.id)}
        >
          <Trash2 className="size-4" />
          {t("map.page.delete")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
