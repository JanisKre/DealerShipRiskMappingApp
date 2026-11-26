import { cn } from "@renderer/lib/utils";

/**
 * One labelled setting: label (with an optional ⓘ) and one helper line on
 * the left, the control on the right. Every settings card lays its
 * settings out with it.
 */
export function SettingRow({
  label,
  hint,
  info,
  labelId,
  htmlFor,
  className,
  children,
}: Readonly<{
  label: React.ReactNode;
  /** At most one short helper line; background goes into `info`. */
  hint?: React.ReactNode;
  /** The ⓘ next to the label (SettingInfo or TileInfo). */
  info?: React.ReactNode;
  /** Lets a control without its own text name itself by the label. */
  labelId?: string;
  /** Makes the label a <label> for this control id. */
  htmlFor?: string;
  className?: string;
  children: React.ReactNode;
}>): React.JSX.Element {
  const Label = htmlFor ? "label" : "p";
  return (
    <div
      className={cn(
        "grid gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[1fr_auto] sm:items-center",
        className,
      )}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-1">
          <Label
            className="text-sm font-medium"
            id={labelId}
            {...(htmlFor ? { htmlFor } : {})}
          >
            {label}
          </Label>
          {info}
        </div>
        {hint != null && hint !== "" && (
          <p className="text-xs text-muted-foreground">{hint}</p>
        )}
      </div>
      {children}
    </div>
  );
}
