import * as React from "react";
import * as SliderPrimitive from "@radix-ui/react-slider";
import { cn } from "@renderer/lib/utils";

/**
 * shadcn/ui Slider (Radix) with a single thumb. The app's call sites work
 * with one number, so `value`/`onValueChange` take a number instead of
 * Radix's array. `id`, `aria-label` and `aria-labelledby` go to the thumb,
 * the focusable part. The thumb is a `span`, which a `<Label htmlFor>` does
 * not name: give the label an id and pass it as `aria-labelledby`.
 */
export interface SliderProps extends Omit<
  React.ComponentProps<typeof SliderPrimitive.Root>,
  "value" | "defaultValue" | "onValueChange" | "onValueCommit"
> {
  value?: number;
  onValueChange?: (value: number) => void;
  onValueCommit?: (value: number) => void;
}

export function Slider({
  className,
  value,
  onValueChange,
  onValueCommit,
  min = 0,
  max = 1,
  step = 0.05,
  id,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  ...props
}: SliderProps): React.JSX.Element {
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      className={cn(
        "relative flex w-full touch-none items-center select-none data-[disabled]:opacity-50",
        className,
      )}
      min={min}
      max={max}
      step={step}
      value={value == null ? undefined : [value]}
      onValueChange={(v) => {
        if (v[0] != null) onValueChange?.(v[0]);
      }}
      onValueCommit={(v) => {
        if (v[0] != null) onValueCommit?.(v[0]);
      }}
      {...props}
    >
      <SliderPrimitive.Track
        data-slot="slider-track"
        className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-muted"
      >
        <SliderPrimitive.Range
          data-slot="slider-range"
          className="absolute h-full bg-primary"
        />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        data-slot="slider-thumb"
        id={id}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        className="block size-4 shrink-0 rounded-full border border-primary bg-background shadow-sm transition-[color,box-shadow] hover:ring-4 hover:ring-ring/50 focus-visible:ring-4 focus-visible:ring-ring/50 focus-visible:outline-hidden disabled:pointer-events-none"
      />
    </SliderPrimitive.Root>
  );
}
