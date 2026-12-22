/**
 * Pictures of the click demos, one file per scene, language and colour
 * scheme (scripts/capture-screenshots.cjs writes them from the built demo).
 * They stand in for a demo until it has loaded (components/live-demo.tsx).
 */
const FILES = import.meta.glob<string>("../assets/screenshots/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});

export type Shot = "map" | "boundary" | "vehicles" | "hail";

/** The picture of a scene in a language and colour scheme. */
export function shotImage(shot: Shot, lang: "en" | "de" | "fr", dark: boolean): string {
  return FILES[
    `../assets/screenshots/demo-${shot}-${lang}-${dark ? "dark" : "light"}.webp`
  ];
}
