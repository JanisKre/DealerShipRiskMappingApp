import { useState } from "react";
import { ChevronRight } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@renderer/components/ui/collapsible";
import { cn } from "@renderer/lib/utils";

/**
 * The app's one fold for a section inside a card, panel or dialog: what the
 * section is, its current value in a few words, and the detail on demand.
 * Card-level folds use FoldableCard; both are the shadcn Collapsible with
 * the same right chevron that turns down when open.
 *
 * The content is created when the row is first opened (charts need a
 * visible box to size themselves) and then kept, so a result the user
 * produced inside survives closing the row.
 */
export function Disclosure({
  title,
  titleExtra,
  summary,
  defaultOpen = false,
  open: openProp,
  onOpenChange,
  className,
  contentClassName,
  children,
}: Readonly<{
  title: React.ReactNode;
  /** After the row, outside the toggle (the ⓘ button). */
  titleExtra?: React.ReactNode;
  /** The current value or state, shown while closed and open. */
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  /** Controlled open state, for a caller that opens it from elsewhere. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  contentClassName?: string;
  children: React.ReactNode;
}>): React.JSX.Element {
  const [ownOpen, setOwnOpen] = useState(defaultOpen);
  const open = openProp ?? ownOpen;
  const [mountedOnce, setMounted] = useState(defaultOpen);
  const mounted = mountedOnce || open;
  const trigger = (
    <CollapsibleTrigger
      className={cn(
        "flex items-center gap-2 rounded-md px-3 py-2 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        titleExtra == null ? "w-full" : "min-w-0 flex-1",
      )}
    >
      <ChevronRight
        aria-hidden
        className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 [[data-state=open]>&]:rotate-90"
      />
      <span className="min-w-0 font-medium">{title}</span>
      {summary != null && summary !== "" && (
        <span className="ml-auto min-w-0 truncate text-xs text-muted-foreground">
          {summary}
        </span>
      )}
    </CollapsibleTrigger>
  );
  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        if (next) setMounted(true);
        setOwnOpen(next);
        onOpenChange?.(next);
      }}
      className={cn("group/disclosure rounded-md border text-sm", className)}
    >
      {titleExtra == null ? (
        trigger
      ) : (
        <div className="flex items-center gap-1 pr-2">
          {trigger}
          {titleExtra}
        </div>
      )}
      {/* forceMount keeps the content once created; closed it is hidden. */}
      {mounted && (
        <CollapsibleContent
          forceMount
          className={cn(
            "border-t p-3 data-[state=closed]:hidden",
            contentClassName,
          )}
        >
          {children}
        </CollapsibleContent>
      )}
    </Collapsible>
  );
}
