/**
 * Screenshots of the desktop app on the public sample portfolio, one file per
 * language and colour scheme (scripts/capture-screenshots.cjs writes them).
 * `vehicles` is an image-only close-up and has a single file. They stand in
 * for the click demos until a visitor starts one (components/live-demo.tsx).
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
} as const satisfies Record<string, { width: number; height: number; localized: boolean }>;

export type Shot = keyof typeof SHOTS;

/** The picture of a shot in a language and colour scheme, with its size. */
export function shotImage(
  shot: Shot,
  lang: "en" | "de" | "fr",
  dark: boolean,
): { src: string; width: number; height: number } {
  const { width, height, localized } = SHOTS[shot];
  const name = localized ? `app-${shot}-${lang}-${dark ? "dark" : "light"}` : `app-${shot}`;
  return { src: FILES[`../assets/screenshots/${name}.webp`], width, height };
}
