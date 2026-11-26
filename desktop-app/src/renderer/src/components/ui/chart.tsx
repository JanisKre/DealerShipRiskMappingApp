import * as React from "react";
import * as RechartsPrimitive from "recharts";
import { cn } from "@renderer/lib/utils";

/**
 * Slim chart wrapper (recharts v2). `ChartContainer` provides a
 * ResponsiveContainer and injects one CSS variable `--color-<key>` per
 * series, so tooltips and legend use the same colours.
 */

export interface ChartConfig {
  [key: string]: { label?: React.ReactNode; color?: string };
}

interface ChartContextValue {
  config: ChartConfig;
}

const ChartContext = React.createContext<ChartContextValue | null>(null);

export function useChartConfig(): ChartConfig {
  const ctx = React.useContext(ChartContext);
  return ctx?.config ?? {};
}

const ChartContainer = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & {
    config: ChartConfig;
    children: React.ComponentProps<
      typeof RechartsPrimitive.ResponsiveContainer
    >["children"];
  }
>(({ className, config, children, ...props }, ref) => {
  const styleVars = React.useMemo<React.CSSProperties>(() => {
    const vars: Record<string, string> = {};
    for (const [key, value] of Object.entries(config)) {
      if (value.color) vars[`--color-${key}`] = value.color;
    }
    return vars as React.CSSProperties;
  }, [config]);

  return (
    <ChartContext.Provider value={{ config }}>
      <div
        ref={ref}
        className={cn("flex aspect-video justify-center text-xs", className)}
        style={styleVars}
        {...props}
      >
        <RechartsPrimitive.ResponsiveContainer>
          {children}
        </RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  );
});
ChartContainer.displayName = "ChartContainer";

const ChartTooltip = RechartsPrimitive.Tooltip;

/** Einfacher Tooltip-Inhalt im Card-Stil. */
function ChartTooltipContent({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number | string; color?: string }>;
  label?: React.ReactNode;
}): React.JSX.Element | null {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-background px-3 py-2 text-xs shadow-md">
      {label != null && <div className="mb-1 font-medium">{label}</div>}
      <div className="flex flex-col gap-0.5">
        {payload.map((item, i) => (
          <div key={i} className="flex items-center gap-2">
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: item.color ?? "currentColor" }}
            />
            <span className="text-muted-foreground">{item.name}</span>
            <span className="ml-auto font-mono font-medium">{item.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * One look for every chart of the app (dashboard tiles, AI dashboards,
 * detail dialog): axis and bar labels in the smallest text size (text-xs),
 * a faint horizontal grid, the same hover cursor.
 */
const CHART_FONT_SIZE = 12;
const CHART_TICK = { fontSize: CHART_FONT_SIZE } as const;
const CHART_GRID_OPACITY = 0.15;
const CHART_CURSOR = { fillOpacity: 0.08 } as const;

let measureContext: OffscreenCanvasRenderingContext2D | null | undefined;

/** Width of `text` in px at the chart font; an estimate without a canvas. */
function chartTextWidth(text: string, fontSize = CHART_FONT_SIZE): number {
  if (measureContext === undefined) {
    measureContext =
      typeof OffscreenCanvas === "undefined"
        ? null
        : new OffscreenCanvas(1, 1).getContext("2d");
  }
  if (!measureContext) return text.length * fontSize * 0.6;
  const family =
    typeof document === "undefined"
      ? "sans-serif"
      : getComputedStyle(document.body).fontFamily || "sans-serif";
  measureContext.font = `${fontSize}px ${family}`;
  return measureContext.measureText(text).width;
}

/**
 * Shortens an axis label with "…" at the end until it fits `maxWidth` px.
 * Recharts does not clip category labels itself: a long name ran past the
 * left edge of the chart and lost its beginning.
 */
function fitChartLabel(
  text: string,
  maxWidth: number,
  fontSize = CHART_FONT_SIZE,
): string {
  if (chartTextWidth(text, fontSize) <= maxWidth) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = `${text.slice(0, mid).trimEnd()}…`;
    if (chartTextWidth(candidate, fontSize) <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return `${text.slice(0, low).trimEnd()}…`;
}

/** The tooltip box of every chart: a title line and muted detail lines. */
function ChartTooltipBox({
  title,
  children,
}: Readonly<{
  title: React.ReactNode;
  children?: React.ReactNode;
}>): React.JSX.Element {
  return (
    <div className="max-w-64 rounded-lg border bg-background px-3 py-2 text-xs shadow-md">
      <div className="mb-1 font-medium">{title}</div>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  );
}

export {
  CHART_CURSOR,
  CHART_FONT_SIZE,
  CHART_GRID_OPACITY,
  CHART_TICK,
  ChartContainer,
  ChartTooltip,
  ChartTooltipBox,
  ChartTooltipContent,
  fitChartLabel,
};
