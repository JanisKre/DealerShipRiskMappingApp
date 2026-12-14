import { Button } from "@renderer/components/ui/button";

/**
 * One figure of a small `<dl>` grid: label, value and an optional hint;
 * with `onClick` the whole card is the button.
 */
export function Figure({
  label,
  value,
  hint,
  onClick,
}: Readonly<{
  label: string;
  value: string;
  hint?: string;
  onClick?: () => void;
}>): React.JSX.Element {
  // A <dl> may only hold <dt>/<dd> groups (in a <div>), so a clickable
  // figure keeps the group and puts the button inside the value; its
  // `after` layer stretches the click and focus area over the whole card.
  return (
    <div
      className={
        onClick
          ? "relative rounded-lg border px-2.5 py-2 transition-colors hover:bg-accent"
          : "rounded-lg border px-2.5 py-2"
      }
    >
      <dt className="text-xs leading-tight text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-base font-semibold leading-snug tabular-nums">
        {onClick ? (
          <Button
            variant="link"
            size="inline"
            onClick={onClick}
            aria-label={[label, value, hint].filter(Boolean).join(", ")}
            className="whitespace-normal text-left font-semibold text-foreground after:absolute after:inset-0 after:rounded-lg focus-visible:ring-0 focus-visible:after:ring-[3px] focus-visible:after:ring-ring/50"
          >
            {value}
          </Button>
        ) : (
          value
        )}
      </dd>
      {hint && (
        <dd className="mt-0.5 text-xs leading-tight text-muted-foreground">
          {hint}
        </dd>
      )}
    </div>
  );
}
