/** Building blocks of the map's layer panel: sections and layer switches. */
import { useEffect, useRef, useState } from "react";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { Badge } from "@renderer/components/ui/badge";
import { Checkbox } from "@renderer/components/ui/checkbox";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";

/**
 * A section of the panel (basemap, overlays, editing, hail scenarios): the
 * app's Disclosure, with its current state as a badge beside the title.
 */
export function Section({
  icon,
  title,
  badge,
  defaultOpen = false,
  forceOpen = false,
  tall = false,
  children,
}: Readonly<{
  icon?: React.ReactNode;
  title: string;
  badge?: string;
  defaultOpen?: boolean;
  /** Opens the section when it turns true (e.g. editing started elsewhere). */
  forceOpen?: boolean;
  /**
   * A section with a whole form (hail scenarios): opened, it moves to the
   * top of the panel, so as much of it as fits is in view.
   */
  tall?: boolean;
  children: React.ReactNode;
}>): React.JSX.Element {
  const [open, setOpen] = useState(defaultOpen || forceOpen);
  const rootRef = useRef<HTMLDivElement>(null);
  const openedByClick = useRef(false);
  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);
  // An opened section can lie below the visible part of the panel: bring
  // it into view (UW-25).
  useEffect(() => {
    if (!open || !openedByClick.current) return;
    openedByClick.current = false;
    rootRef.current?.scrollIntoView({
      block: tall ? "start" : "nearest",
      behavior: "smooth",
    });
  }, [open, tall]);
  return (
    <div ref={rootRef} className="-mx-3 border-t first:border-t-0">
      <Disclosure
        title={
          <span className="flex items-center gap-1.5">
            {icon && (
              <span className="text-muted-foreground [&_svg]:size-4">
                {icon}
              </span>
            )}
            {title}
          </span>
        }
        summary={badge ? <Badge variant="secondary">{badge}</Badge> : undefined}
        open={open}
        onOpenChange={(next) => {
          openedByClick.current = next;
          setOpen(next);
        }}
        className="rounded-none border-0"
        contentClassName="border-t-0 px-3 pb-3 pt-1"
      >
        {children}
      </Disclosure>
    </div>
  );
}

export function LayerToggle({
  label,
  hint,
  notice,
  checked,
  onChange,
}: Readonly<{
  label: string;
  /**
   * What the layer shows, for names that do not say it themselves. Shown
   * under the name while the layer is on; while it is off, on hover only,
   * so the list of overlays stays short.
   */
  hint?: string;
  /** Shown instead of the hint while the layer is on, e.g. what it needs. */
  notice?: string;
  checked: boolean;
  onChange: () => void;
}>): React.JSX.Element {
  const line = checked ? (notice ?? hint) : undefined;
  const row = (
    // Long labels wrap in a narrow panel instead of being clipped.
    <label className="flex cursor-pointer items-start gap-2 text-sm leading-snug">
      <Checkbox
        checked={checked}
        onCheckedChange={onChange}
        className="mt-px shrink-0"
      />
      <span className="min-w-0">
        {label}
        {line && (
          <span className="block text-xs leading-snug text-muted-foreground">
            {line}
          </span>
        )}
      </span>
    </label>
  );
  // While off, what the layer shows comes on hover (native titles do not
  // show in Electron).
  if (checked || !hint) return row;
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>{row}</TooltipTrigger>
      <TooltipContent side="left" className="max-w-56">
        {hint}
      </TooltipContent>
    </Tooltip>
  );
}

/** A titled group of toggles inside a panel section. */
export function ToggleGroup({
  title,
  children,
}: Readonly<{ title: string; children: React.ReactNode }>): React.JSX.Element {
  return (
    <div role="group" aria-label={title} className="space-y-1.5">
      <div className="text-xs font-medium text-muted-foreground">{title}</div>
      {children}
    </div>
  );
}
