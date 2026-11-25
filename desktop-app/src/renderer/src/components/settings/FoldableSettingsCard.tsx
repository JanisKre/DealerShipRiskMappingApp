import { forwardRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@renderer/components/ui/card";
import { cn } from "@renderer/lib/utils";

/**
 * A settings card that starts folded: title, its ⓘ and status badge, and a
 * one-line summary. Opening it shows the full description and the
 * settings. The content stays mounted once opened, so a half-typed entry
 * survives folding it again.
 */
export const FoldableSettingsCard = forwardRef<
  HTMLDivElement,
  Readonly<{
    title: React.ReactNode;
    /** Beside the title, outside the toggle (the ⓘ button). */
    titleExtra?: React.ReactNode;
    /** Right of the title row (a status badge). */
    badge?: React.ReactNode;
    /** One line, shown while folded. */
    summary: string;
    /** Shown while open. */
    description: React.ReactNode;
    /** Controlled open state; otherwise the card starts folded. */
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    className?: string;
    contentClassName?: string;
    children: React.ReactNode;
  }>
>(function FoldableSettingsCard(
  {
    title,
    titleExtra,
    badge,
    summary,
    description,
    open: openProp,
    onOpenChange,
    className,
    contentClassName,
    children,
  },
  ref,
) {
  const [ownOpen, setOwnOpen] = useState(false);
  const open = openProp ?? ownOpen;
  const [mountedOnce, setMountedOnce] = useState(open);
  const mounted = mountedOnce || open;

  function toggle(): void {
    const next = !open;
    if (next) setMountedOnce(true);
    setOwnOpen(next);
    onOpenChange?.(next);
  }

  return (
    <Card ref={ref} className={cn("scroll-mt-8", className)}>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-1.5 text-base">
            <button
              type="button"
              className="flex items-center gap-1.5 rounded-sm text-left focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              aria-expanded={open}
              onClick={toggle}
            >
              <ChevronRight
                className={cn(
                  "size-4 shrink-0 text-muted-foreground transition-transform duration-150",
                  open && "rotate-90",
                )}
              />
              {title}
            </button>
            {titleExtra}
          </CardTitle>
          {badge}
        </div>
        <CardDescription className="pl-5.5">
          {open ? description : summary}
        </CardDescription>
      </CardHeader>
      {mounted && (
        <CardContent className={cn(contentClassName, !open && "hidden")}>
          {children}
        </CardContent>
      )}
    </Card>
  );
});
