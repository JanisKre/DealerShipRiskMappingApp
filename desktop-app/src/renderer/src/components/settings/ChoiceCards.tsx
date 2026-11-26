import { useId } from "react";
import type { LucideIcon } from "lucide-react";
import {
  RadioGroup,
  RadioGroupItem,
} from "@renderer/components/ui/radio-group";
import { cn } from "@renderer/lib/utils";

export interface Choice<T extends string> {
  value: T;
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: LucideIcon;
  disabled?: boolean;
}

/**
 * One of a few described options (AI provider, local runtime, imagery
 * source) as the shadcn RadioGroup: a bordered row per option with its
 * radio, title and one line, arrow keys between them. Short options
 * without a description use ToggleGroup instead.
 */
export function ChoiceCards<T extends string>({
  value,
  choices,
  onChange,
  label,
  className,
}: Readonly<{
  value: T | null;
  choices: ReadonlyArray<Choice<T>>;
  onChange: (value: T) => void;
  /** Names the group for screen readers. */
  label: string;
  className?: string;
}>): React.JSX.Element {
  const id = useId();
  return (
    <RadioGroup
      value={value ?? ""}
      onValueChange={(next) => onChange(next as T)}
      aria-label={label}
      className={cn("gap-2 sm:grid-cols-2", className)}
    >
      {choices.map((choice) => {
        const itemId = `${id}-${choice.value}`;
        const Icon = choice.icon;
        return (
          <label
            key={choice.value}
            htmlFor={itemId}
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/50 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5",
              choice.disabled &&
                "cursor-not-allowed opacity-60 hover:bg-transparent",
            )}
          >
            <RadioGroupItem
              id={itemId}
              value={choice.value}
              disabled={choice.disabled}
              className="mt-0.5"
            />
            {Icon && (
              <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0">
              <span className="block text-sm font-medium">{choice.title}</span>
              {choice.description != null && (
                <span className="block text-xs text-muted-foreground">
                  {choice.description}
                </span>
              )}
            </span>
          </label>
        );
      })}
    </RadioGroup>
  );
}
