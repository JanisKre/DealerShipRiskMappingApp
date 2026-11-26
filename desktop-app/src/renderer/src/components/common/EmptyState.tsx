import type { LucideIcon } from "lucide-react";
import { cn } from "@renderer/lib/utils";

type EmptyStateProps = {
  icon?: LucideIcon;
  title: string;
  description?: React.ReactNode;
  /** Optional actions (buttons). */
  action?: React.ReactNode;
  /**
   * Inside a card, list, panel or popover: no dashed frame, less space,
   * a small icon. The full form is for a page or a large empty area.
   */
  compact?: boolean;
  className?: string;
};

/**
 * The app's one empty state: icon, title, description, optional actions.
 * Every "nothing here yet" uses it, the full form on a page, `compact`
 * inside lists and panels, so the same situation never reads two ways.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  compact = false,
  className,
}: EmptyStateProps): React.JSX.Element {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center",
        compact
          ? "gap-2 px-3 py-6"
          : "gap-3 rounded-xl border border-dashed p-10",
        className,
      )}
    >
      {Icon && (
        <div
          className={cn(
            "bg-muted text-muted-foreground flex items-center justify-center rounded-full",
            compact ? "size-9" : "size-12",
          )}
        >
          <Icon className={compact ? "size-4" : "size-6"} />
        </div>
      )}
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">{title}</h3>
        {description && (
          <div className="text-muted-foreground mx-auto max-w-sm text-sm">
            {description}
          </div>
        )}
      </div>
      {action && (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {action}
        </div>
      )}
    </div>
  );
}
