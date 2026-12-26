import { useCallback, useEffect, useId, useRef, useState } from "react";
import { api } from "@studio/api";
import { TILE_PX, type Pt } from "./geometry";
import { GRID, SITE_PX, type Rect } from "./site";

interface View {
  z: number;
  px: number;
  py: number;
}

/** Pointer travel (screen px) from which a press is a drag, not a click. */
const DRAG_PX = 4;

/**
 * A site as one image: its nine tiles side by side, zoom with the wheel, drag
 * to move. `focus` is the part to show; a new one moves the view there.
 */
export function SiteCanvas({
  tiles,
  set,
  focus,
  brighten,
  label,
  cursor = "default",
  onClick,
  children,
}: {
  /** The nine tile names, row by row. */
  tiles: string[];
  /** The set of sites the tiles belong to; none: the labelled ones. */
  set?: string;
  focus: Rect;
  /** Lifts the shadows; bright parts stay as they are. */
  brighten: boolean;
  label: string;
  cursor?: string;
  onClick?: (p: Pt, shift: boolean) => void;
  /** Drawn over the image in site pixels; gets the zoom for sizes on screen. */
  children: (zoom: number) => React.ReactNode;
}): React.JSX.Element {
  const filter = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<View>({ z: 1, px: 0, py: 0 });
  const press = useRef<{ x: number; y: number; view: View } | null>(null);
  const [dragging, setDragging] = useState(false);
  const { x, y, w, h } = focus;

  const fit = useCallback((): void => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box?.width) return;
    const z = Math.min(box.width / w, box.height / h);
    setView({
      z,
      px: (box.width - w * z) / 2 - x * z,
      py: (box.height - h * z) / 2 - y * z,
    });
  }, [x, y, w, h]);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  // Wheel / pinch zoom around the pointer (needs a non-passive listener).
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const r = svg.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      setView((v) => {
        const step = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
        const z = Math.min(12, Math.max(0.2, v.z * step));
        return {
          z,
          px: mx - ((mx - v.px) / v.z) * z,
          py: my - ((my - v.py) / v.z) * z,
        };
      });
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, []);

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>): void => {
    const start = press.current;
    press.current = null;
    if (!start || dragging) {
      setDragging(false);
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    onClick?.(
      [
        (e.clientX - r.left - view.px) / view.z,
        (e.clientY - r.top - view.py) / view.z,
      ],
      e.shiftKey,
    );
  };

  return (
    <svg
      ref={svgRef}
      role="application"
      tabIndex={0}
      aria-label={label}
      className="absolute inset-0 size-full touch-none bg-black outline-none select-none"
      style={{ cursor: dragging ? "grabbing" : cursor }}
      onPointerDown={(e) => {
        if (e.button > 1) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        press.current = { x: e.clientX, y: e.clientY, view };
      }}
      onPointerMove={(e) => {
        const start = press.current;
        if (!start) return;
        const [dx, dy] = [e.clientX - start.x, e.clientY - start.y];
        if (!dragging && Math.hypot(dx, dy) < DRAG_PX) return;
        setDragging(true);
        setView({
          ...start.view,
          px: start.view.px + dx,
          py: start.view.py + dy,
        });
      }}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        press.current = null;
        setDragging(false);
      }}
    >
      <filter id={filter} colorInterpolationFilters="sRGB">
        <feComponentTransfer>
          <feFuncR type="gamma" exponent="0.5" />
          <feFuncG type="gamma" exponent="0.5" />
          <feFuncB type="gamma" exponent="0.5" />
        </feComponentTransfer>
      </filter>
      <g transform={`translate(${view.px} ${view.py}) scale(${view.z})`}>
        <g filter={brighten ? `url(#${filter})` : undefined}>
          {tiles.map((stem, i) => (
            <image
              key={stem}
              href={api.imageUrl(stem, set)}
              x={(i % GRID) * TILE_PX}
              y={Math.floor(i / GRID) * TILE_PX}
              width={TILE_PX}
              height={TILE_PX}
            />
          ))}
        </g>
        <rect
          width={SITE_PX}
          height={SITE_PX}
          fill="none"
          stroke="var(--box-existing)"
          vectorEffect="non-scaling-stroke"
        />
        {children(view.z)}
      </g>
    </svg>
  );
}

export const polygonPoints = (corners: Pt[]): string =>
  corners.map((p) => p.join(",")).join(" ");
