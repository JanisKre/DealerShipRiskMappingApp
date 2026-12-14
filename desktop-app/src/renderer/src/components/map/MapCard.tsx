import { forwardRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Card } from "@renderer/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@renderer/components/ui/collapsible";
import { cn } from "@renderer/lib/utils";

/**
 * The one look of every card floating over the map (legend, layers, the
 * hail event and corridor cards): a shadcn Card with the same header — a
 * chevron left of the title that turns when open, an optional icon, the
 * title, a badge and actions on the right — and the same type sizes.
 *
 * `children` is always shown under the header (the figures of a storm);
 * `details` is what the header folds (the legend's entries, the layer
 * sections, a storm's reached locations). A card without `details` has no
 * chevron and its header does not toggle.
 */
export const MapCard = forwardRef<
  HTMLButtonElement,
  Readonly<{
    title: React.ReactNode;
    /** Line under the title (what the card is about), muted. */
    subtitle?: React.ReactNode;
    icon?: React.ReactNode;
    /** Beside the title, inside the toggle (a count, a state). */
    badge?: React.ReactNode;
    /** Right of the header, outside the toggle (icon buttons). */
    actions?: React.ReactNode;
    /** Always visible under the header. */
    children?: React.ReactNode;
    /** Folded under the header. */
    details?: React.ReactNode;
    /** Pinned under the folded part while it is open (an action bar). */
    footer?: React.ReactNode;
    open?: boolean;
    defaultOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
    className?: string;
    detailsClassName?: string;
    /**
     * Read before the heading when the title alone does not say what the
     * toggle opens ("Details"). The visible heading stays part of the name.
     */
    toggleLabel?: string;
    "data-testid"?: string;
  }>
>(function MapCard(
  {
    title,
    subtitle,
    icon,
    badge,
    actions,
    children,
    details,
    footer,
    open: openProp,
    defaultOpen = false,
    onOpenChange,
    className,
    detailsClassName,
    toggleLabel,
    "data-testid": testId,
  },
  triggerRef,
) {
  const [ownOpen, setOwnOpen] = useState(defaultOpen);
  const open = openProp ?? ownOpen;
  const foldable = details != null;

  const heading = (
    <>
      {foldable && toggleLabel && (
        <span className="sr-only">{`${toggleLabel}: `}</span>
      )}
      {foldable && (
        <ChevronRight
          aria-hidden
          // Turns with its own trigger's state, not with any open ancestor.
          className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-150 [[data-state=open]>&]:rotate-90"
        />
      )}
      {icon && (
        <span className="mt-0.5 flex shrink-0 text-muted-foreground [&_svg]:size-4">
          {icon}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-sm font-semibold">
            {title}
          </span>
          {badge}
        </span>
        {subtitle && (
          <span className="truncate text-xs font-normal text-muted-foreground">
            {subtitle}
          </span>
        )}
      </span>
    </>
  );

  return (
    <Collapsible
      open={foldable ? open : true}
      onOpenChange={(next) => {
        setOwnOpen(next);
        onOpenChange?.(next);
      }}
      asChild
    >
      <Card
        data-slot="card"
        data-testid={testId}
        className={cn(
          "pointer-events-auto flex max-h-full min-h-0 w-full flex-col overflow-hidden rounded-lg text-sm shadow-lg",
          className,
        )}
      >
        <div className="flex shrink-0 items-start gap-1 px-3 py-2">
          {foldable ? (
            <CollapsibleTrigger
              ref={triggerRef}
              className="-mx-1 flex min-w-0 flex-1 items-start gap-1.5 rounded-md px-1 py-0.5 text-left text-card-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {heading}
            </CollapsibleTrigger>
          ) : (
            <div className="flex min-w-0 flex-1 items-start gap-1.5 py-0.5">
              {heading}
            </div>
          )}
          {actions && (
            <div className="-my-0.5 -mr-1 flex shrink-0 items-center gap-0.5">
              {actions}
            </div>
          )}
        </div>
        {children && <div className="shrink-0 px-3 pb-2.5">{children}</div>}
        {foldable && (
          <CollapsibleContent
            className={cn(
              "flex min-h-0 flex-col border-t data-[state=closed]:hidden",
            )}
          >
            <div
              className={cn(
                "min-h-0 overflow-y-auto px-3 py-2.5",
                detailsClassName,
              )}
            >
              {details}
            </div>
            {footer && <div className="shrink-0 border-t">{footer}</div>}
          </CollapsibleContent>
        )}
      </Card>
    </Collapsible>
  );
});
