import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@renderer/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";

/** An export button that asks for the format: Excel or CSV. */
export function ExportFormatMenu({
  label,
  compact = false,
  disabled = false,
  onExport,
}: Readonly<{
  label: string;
  /** Icon only, with the label as its tooltip (map cards). */
  compact?: boolean;
  disabled?: boolean;
  onExport: (format: "excel" | "csv") => Promise<void>;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  async function run(format: "excel" | "csv"): Promise<void> {
    setBusy(true);
    try {
      await onExport(format);
    } finally {
      setBusy(false);
    }
  }
  const icon = busy ? <Loader2 className="animate-spin" /> : <Download />;
  const trigger = (
    <DropdownMenuTrigger asChild>
      <Button
        variant={compact ? "ghost" : "outline"}
        size={compact ? "icon-xs" : "sm"}
        aria-label={compact ? label : undefined}
        disabled={disabled || busy}
      >
        {icon}
        {!compact && label}
      </Button>
    </DropdownMenuTrigger>
  );
  return (
    <DropdownMenu>
      {compact ? (
        <Tooltip delayDuration={150}>
          <TooltipTrigger asChild>{trigger}</TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      ) : (
        trigger
      )}
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => void run("excel")}>
          {t("ui.exportAsExcel")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void run("csv")}>
          {t("ui.exportAsCsv")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
