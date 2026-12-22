import { type Localized, useLang } from "@/lib/i18n";
import marks from "@/assets/docs/marks.json";

/**
 * Real screenshots of the app for the docs pages, one file per language
 * (scripts/capture-docs.mjs takes them and writes marks.json: the size of
 * each picture and where its numbered markers sit, in percent).
 */
const FILES = import.meta.glob<string>("../assets/docs/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});

export type DocShot = keyof typeof marks;

type ShotInfo = Record<"en" | "de" | "fr", { w: number; h: number; marks: number[][] }>;

export type Figure = {
  shot: DocShot;
  /** What the picture shows; also its alternative text. */
  caption: Localized;
  /** One explanation per numbered marker, in the order of the script. */
  legend?: Localized<string[]>;
};

const ENLARGE: Localized = {
  en: "Open the screenshot in full size",
  de: "Screenshot in voller Größe öffnen",
  fr: "Ouvrir la capture en taille réelle",
};

export function DocsFigure({ shot, caption, legend }: Figure): React.JSX.Element {
  const lang = useLang();
  const info = (marks as Record<DocShot, ShotInfo>)[shot][lang];
  const src = FILES[`../assets/docs/${shot}-${lang}.webp`];
  return (
    <figure className="mt-6">
      <a href={src} aria-label={`${ENLARGE[lang]}: ${caption[lang]}`} className="relative block w-fit max-w-full">
        <img
          src={src}
          alt={caption[lang]}
          width={info.w}
          height={info.h}
          loading="lazy"
          className="h-auto max-w-full rounded-lg border shadow-sm"
        />
        {legend &&
          info.marks.map(([x, y], i) => (
            <span
              key={i}
              aria-hidden
              style={{ left: `${x}%`, top: `${y}%` }}
              className="bg-primary text-primary-foreground absolute flex size-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-[11px] font-semibold shadow ring-2 ring-white sm:size-6 sm:text-xs"
            >
              {i + 1}
            </span>
          ))}
      </a>
      <figcaption className="text-muted-foreground mt-3 text-sm">
        {caption[lang]}
        {legend && (
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            {legend[lang].map((text, i) => (
              <li key={i}>{text}</li>
            ))}
          </ol>
        )}
      </figcaption>
    </figure>
  );
}
