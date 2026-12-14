import { forwardRef, useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@renderer/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@renderer/components/ui/collapsible";
import { cn } from "@renderer/lib/utils";
import { useFoldStore } from "@renderer/store/foldStore";

/**
 * The app's one fold for a whole card (Settings, Parameters): title, its ⓘ
 * and a status badge, and a one-line summary while folded. Opening it shows
 * the full description and the content. A section inside a card folds with
 * Disclosure, the same Collapsible and chevron. The content stays mounted
 * once opened, so a half-typed entry survives folding it again.
 *
 * What starts open is the caller's `defaultOpen`: the card the user came
 * for, or one whose state needs them. With a `foldId` the user's own choice
 * wins over that default until the app is closed.
 */
export const FoldableCard = forwardRef<
  HTMLDivElement,
  Readonly<{
    title: React.ReactNode;
    /** Beside the title, outside the toggle (the ⓘ button). */
    titleExtra?: React.ReactNode;
    /** Right of the title row (a status badge). */
    badge?: React.ReactNode;
    /** One line, shown while folded. */
    summary: React.ReactNode;
    /** Shown while open; the summary stays when there is none. */
    description?: React.ReactNode;
    /** Controlled open state; otherwise `defaultOpen`. */
    open?: boolean;
    /**
     * Open without the user asking. May turn true after loading (a missing
     * model, an update): the card then opens, unless the user folded it.
     */
    defaultOpen?: boolean;
    /** Keeps the user's fold across tab and page changes, by this id. */
    foldId?: string;
    onOpenChange?: (open: boolean) => void;
    className?: string;
    contentClassName?: string;
    children: React.ReactNode;
  }>
>(function FoldableCard(
  {
    title,
    titleExtra,
    badge,
    summary,
    description,
    open: openProp,
    defaultOpen = false,
    foldId,
    onOpenChange,
    className,
    contentClassName,
    children,
  },
  ref,
) {
  const remembered = useFoldStore((s) =>
    foldId === undefined ? undefined : s.open[foldId],
  );
  const remember = useFoldStore((s) => s.setOpen);
  const [ownOpen, setOwnOpen] = useState(defaultOpen);
  useEffect(() => {
    if (defaultOpen) setOwnOpen(true);
  }, [defaultOpen]);
  const open = openProp ?? remembered ?? ownOpen;
  const [mountedOnce, setMountedOnce] = useState(open);
  const mounted = mountedOnce || open;

  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        if (next) setMountedOnce(true);
        setOwnOpen(next);
        if (foldId !== undefined) remember(foldId, next);
        onOpenChange?.(next);
      }}
      asChild
    >
      <Card
        ref={ref}
        data-slot="card"
        className={cn("group/foldable scroll-mt-8", className)}
      >
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex min-w-0 items-center gap-1.5 text-base">
              <CollapsibleTrigger className="flex min-w-0 items-center gap-1.5 rounded-sm text-left focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                <ChevronRight
                  aria-hidden
                  className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 [[data-state=open]>&]:rotate-90"
                />
                {title}
              </CollapsibleTrigger>
              {titleExtra}
            </CardTitle>
            {badge}
          </div>
          <CardDescription className="pl-5.5">
            {open ? (description ?? summary) : summary}
          </CardDescription>
        </CardHeader>
        {mounted && (
          <CollapsibleContent forceMount asChild>
            <CardContent
              className={cn("data-[state=closed]:hidden", contentClassName)}
            >
              {children}
            </CardContent>
          </CollapsibleContent>
        )}
      </Card>
    </Collapsible>
  );
});
