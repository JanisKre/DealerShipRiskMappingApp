import { useLang } from "@/lib/i18n";
import { useDark } from "@/lib/theme";
import { cn } from "@/lib/utils";

/**
 * Screenshots of the desktop app on the public sample portfolio, one file per
 * language and colour scheme (scripts/capture-screenshots.cjs writes them).
 * `vehicles` is an image-only close-up and has a single file.
 */
const FILES = import.meta.glob<string>("../assets/screenshots/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});

const SHOTS = {
  map: { width: 2400, height: 1500, localized: true },
  boundary: { width: 1660, height: 690, localized: true },
  vehicles: { width: 1200, height: 500, localized: false },
  risk: { width: 1660, height: 610, localized: true },
} as const;

export type Shot = keyof typeof SHOTS;

export function Screenshot({
  shot,
  alt,
  priority = false,
  className,
  imgClassName,
}: {
  shot: Shot;
  alt: string;
  /** Above the fold: load eagerly instead of lazily. */
  priority?: boolean;
  className?: string;
  imgClassName?: string;
}): React.JSX.Element {
  const lang = useLang();
  const dark = useDark();
  const { width, height, localized } = SHOTS[shot];
  const name = localized ? `app-${shot}-${lang}-${dark ? "dark" : "light"}` : `app-${shot}`;

  return (
    <div className={cn("bg-muted overflow-hidden rounded-xl border", className)}>
      <img
        src={FILES[`../assets/screenshots/${name}.webp`]}
        alt={alt}
        width={width}
        height={height}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        className={cn("block h-auto w-full", imgClassName)}
      />
    </div>
  );
}
