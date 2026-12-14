import { useId, useState } from "react";
import { type Localized, useLang } from "@/lib/i18n";
import { useDark } from "@/lib/theme";
import { cn } from "@/lib/utils";

/**
 * Screenshots of the desktop app on the public sample portfolio, one file per
 * language and colour scheme (scripts/capture-screenshots.cjs writes them).
 * `vehicles` is an image-only close-up and has a single file.
 *
 * Each picture has a few marked areas a visitor can click: the area is lit,
 * the rest dimmed, and a line below says what it shows. The areas are given
 * in percent of the picture, so they hold for every language and colour
 * scheme (the app's layout is the same in all of them). After a re-shoot on
 * another site or window size, check them against the new pictures.
 */
const FILES = import.meta.glob<string>("../assets/screenshots/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});

/** Left, top, width and height in percent of the picture. */
type Box = readonly [number, number, number, number];
/**
 * A marked area. `dot` moves its number from the top left corner to a point
 * in percent of the area, for example onto the outline it stands for.
 */
type Spot = { key: string; box: Box; dot?: readonly [number, number] };

/**
 * `phone` sets how wide the picture is on phones, in percent of its frame:
 * above 100 % the frame shows a part of it at a readable size, around `focus`
 * (0 to 1 from the left) or around the area that is selected.
 */
const SHOTS = {
  map: {
    width: 2400,
    height: 1500,
    localized: true,
    phone: "max-sm:[--w:120%]",
    focus: 0.53,
    spots: [
      { key: "list", box: [4, 7.6, 22.5, 91] },
      { key: "lot", box: [41.2, 17.2, 38.6, 60], dot: [39, 0] },
      { key: "pin", box: [61.3, 46.6, 5.2, 8.4] },
      { key: "layers", box: [83.2, 90.6, 16, 6.6] },
    ],
  },
  boundary: {
    width: 1660,
    height: 690,
    localized: true,
    phone: "max-sm:[--w:140%]",
    focus: 0,
    spots: [
      { key: "outline", box: [35.6, 13, 28.6, 66.5], dot: [39, 0] },
      { key: "neighbour", box: [25.5, 61.5, 20.5, 22.5] },
      { key: "confidence", box: [1.2, 90.6, 46, 8.4], dot: [100, 20] },
    ],
  },
  vehicles: {
    width: 1200,
    height: 500,
    localized: false,
    phone: "max-sm:[--w:160%]",
    focus: 0.5,
    spots: [
      { key: "counted", box: [19.5, 1.5, 24.5, 97], dot: [0, 12] },
      { key: "outside", box: [1.5, 54, 21, 37] },
    ],
  },
  risk: {
    width: 1660,
    height: 610,
    localized: true,
    phone: "max-sm:[--w:170%]",
    focus: 0,
    spots: [
      { key: "eal", box: [1.6, 5.4, 32, 27], dot: [97, 0] },
      { key: "count", box: [34, 5.4, 32, 27], dot: [97, 0] },
      { key: "exposure", box: [66.4, 5.4, 32, 27], dot: [97, 0] },
      { key: "formula", box: [1.6, 65.2, 96.8, 13], dot: [97.7, 25] },
      { key: "net", box: [1.2, 79.8, 64, 19], dot: [100, 20] },
    ],
  },
} as const satisfies Record<
  string,
  {
    width: number;
    height: number;
    localized: boolean;
    phone: string;
    focus: number;
    spots: readonly Spot[];
  }
>;

export type Shot = keyof typeof SHOTS;

type SpotText = { label: string; text: string };

const SPOTS: {
  [S in Shot]: Localized<Record<(typeof SHOTS)[S]["spots"][number]["key"], SpotText>>;
} = {
  map: {
    en: {
      list: {
        label: "Location list",
        text: "Every location of the portfolio with its hail zone and its expected annual loss, the highest loss first.",
      },
      lot: {
        label: "Lot and vehicles",
        text: "The blue line is the lot, joined from cadastral parcels. Each dot is a vehicle counted on the aerial image, 65 on this lot.",
      },
      pin: {
        label: "Hail zone",
        text: "The pin carries the hail zone of the site, here zone 1, in the same colour as the badge in the list.",
      },
      layers: {
        label: "Layers",
        text: "Layers switch further map content on and off, such as the hail zones and hail scenarios that pass over the portfolio.",
      },
    },
    de: {
      list: {
        label: "Standortliste",
        text: "Jeder Standort des Portfolios mit Hagelzone und erwartetem Jahresschaden, der höchste Schaden zuerst.",
      },
      lot: {
        label: "Gelände und Fahrzeuge",
        text: "Die blaue Linie ist das Gelände, aus Flurstücken verbunden. Jeder Punkt ist ein im Luftbild gezähltes Fahrzeug, 65 auf diesem Gelände.",
      },
      pin: {
        label: "Hagelzone",
        text: "Der Pin trägt die Hagelzone des Standorts, hier Zone 1, in derselben Farbe wie das Kennzeichen in der Liste.",
      },
      layers: {
        label: "Ebenen",
        text: "Ebenen schalten weitere Karteninhalte ein und aus, etwa die Hagelzonen und Hagelszenarien, die über das Portfolio ziehen.",
      },
    },
    fr: {
      list: {
        label: "Liste des sites",
        text: "Chaque site du portefeuille avec sa zone de grêle et sa perte annuelle attendue, la plus élevée en premier.",
      },
      lot: {
        label: "Terrain et véhicules",
        text: "La ligne bleue est le terrain, réuni à partir de parcelles cadastrales. Chaque point est un véhicule compté sur l’image aérienne, 65 sur ce terrain.",
      },
      pin: {
        label: "Zone de grêle",
        text: "Le repère porte la zone de grêle du site, ici la zone 1, dans la même couleur que l’étiquette de la liste.",
      },
      layers: {
        label: "Couches",
        text: "Les couches affichent ou masquent d’autres contenus de la carte, comme les zones de grêle et les scénarios de grêle qui traversent le portefeuille.",
      },
    },
  },
  boundary: {
    en: {
      outline: {
        label: "Suggested outline",
        text: "The outline the app suggests for this site. You confirm it, pick another suggestion or redraw it on the map.",
      },
      neighbour: {
        label: "Car park next door",
        text: "These cars stand outside the boundary and are not counted for this site.",
      },
      confidence: {
        label: "Source and confidence",
        text: "Where the outline comes from, its area and how sure the app is. An outline the app is unsure about goes to the review queue.",
      },
    },
    de: {
      outline: {
        label: "Vorgeschlagener Umriss",
        text: "Der Umriss, den die App für diesen Standort vorschlägt. Du bestätigst ihn, wählst einen anderen Vorschlag oder zeichnest ihn auf der Karte neu.",
      },
      neighbour: {
        label: "Parkplatz nebenan",
        text: "Diese Autos stehen außerhalb der Grenze und werden für diesen Standort nicht gezählt.",
      },
      confidence: {
        label: "Quelle und Sicherheit",
        text: "Woher der Umriss stammt, seine Fläche und wie sicher die App ist. Ein Umriss, bei dem die App unsicher ist, kommt in die Prüfliste.",
      },
    },
    fr: {
      outline: {
        label: "Contour proposé",
        text: "Le contour que l’application propose pour ce site. Vous le confirmez, choisissez une autre proposition ou le redessinez sur la carte.",
      },
      neighbour: {
        label: "Parking voisin",
        text: "Ces voitures se trouvent hors de la limite et ne sont pas comptées pour ce site.",
      },
      confidence: {
        label: "Source et confiance",
        text: "D’où vient le contour, sa surface et le degré de certitude de l’application. Un contour incertain passe dans la file de vérification.",
      },
    },
  },
  vehicles: {
    en: {
      counted: {
        label: "Counted vehicles",
        text: "One dot per vehicle the detection model found inside the boundary. The count runs on your computer.",
      },
      outside: {
        label: "Outside the boundary",
        text: "Cars beyond the blue line belong to the neighbour and carry no dot.",
      },
    },
    de: {
      counted: {
        label: "Gezählte Fahrzeuge",
        text: "Ein Punkt je Fahrzeug, das das Erkennungsmodell innerhalb der Grenze gefunden hat. Die Zählung läuft auf deinem Computer.",
      },
      outside: {
        label: "Außerhalb der Grenze",
        text: "Autos jenseits der blauen Linie gehören zum Nachbarn und tragen keinen Punkt.",
      },
    },
    fr: {
      counted: {
        label: "Véhicules comptés",
        text: "Un point par véhicule que le modèle de détection a trouvé à l’intérieur de la limite. Le comptage s’exécute sur votre ordinateur.",
      },
      outside: {
        label: "Hors de la limite",
        text: "Les voitures au-delà de la ligne bleue appartiennent au voisin et ne portent aucun point.",
      },
    },
  },
  risk: {
    en: {
      eal: {
        label: "Expected annual loss",
        text: "The expected hail loss per year for this site, marked as an estimate, with its rank in the portfolio.",
      },
      count: {
        label: "Vehicles",
        text: "The count from the aerial image with the date of the image. You can correct it by hand.",
      },
      exposure: {
        label: "Exposure",
        text: "Vehicles times the average value per vehicle. The €25,000 is a default that you can change.",
      },
      formula: {
        label: "Formula",
        text: "65 vehicles × 0.01 hail events per year × €2,080 expected damage per vehicle and event. Frequency and damage are placeholder values.",
      },
      net: {
        label: "Net and scenario",
        text: "With a deductible and a maximum indemnity the app also shows net figures. The loss scenario assumes that 15% of the stock value is lost in one event.",
      },
    },
    de: {
      eal: {
        label: "Erwarteter Jahresschaden",
        text: "Der erwartete Hagelschaden pro Jahr für diesen Standort, als Schätzung gekennzeichnet, mit seinem Rang im Portfolio.",
      },
      count: {
        label: "Fahrzeuge",
        text: "Die Zählung aus dem Luftbild mit dem Datum des Bildes. Du kannst sie von Hand korrigieren.",
      },
      exposure: {
        label: "Exposure",
        text: "Fahrzeuge mal Durchschnittswert je Fahrzeug. Die 25.000 € sind eine Vorgabe, die du ändern kannst.",
      },
      formula: {
        label: "Formel",
        text: "65 Fahrzeuge × 0,01 Hagelereignisse pro Jahr × 2.080 € erwarteter Schaden je Fahrzeug und Ereignis. Häufigkeit und Schaden sind Platzhalterwerte.",
      },
      net: {
        label: "Netto und Szenario",
        text: "Mit Selbstbehalt und Höchstentschädigung zeigt die App auch Nettowerte. Das Schadenszenario nimmt an, dass 15 % des Bestandswerts in einem Ereignis verloren gehen.",
      },
    },
    fr: {
      eal: {
        label: "Perte annuelle attendue",
        text: "La perte de grêle attendue par an pour ce site, signalée comme estimation, avec son rang dans le portefeuille.",
      },
      count: {
        label: "Véhicules",
        text: "Le comptage issu de l’image aérienne, avec la date de l’image. Vous pouvez le corriger à la main.",
      },
      exposure: {
        label: "Exposition",
        text: "Véhicules multipliés par la valeur moyenne par véhicule. Les 25 000 € sont une valeur par défaut que vous pouvez modifier.",
      },
      formula: {
        label: "Formule",
        text: "65 véhicules × 0,01 événement de grêle par an × 2 080 € de dommage attendu par véhicule et par événement. Fréquence et dommage sont des valeurs provisoires.",
      },
      net: {
        label: "Net et scénario",
        text: "Avec une franchise et une indemnité maximale, l’application affiche aussi les valeurs nettes. Le scénario de sinistre suppose que 15 % de la valeur du stock sont perdus en un événement.",
      },
    },
  },
};

const HINT: Localized = {
  en: "Click a number in the picture to see what it shows.",
  de: "Klick auf eine Zahl im Bild, um zu sehen, was sie zeigt.",
  fr: "Cliquez sur un numéro de l’image pour voir ce qu’il montre.",
};

export function Screenshot({
  shot,
  alt,
  priority = false,
  className,
}: {
  shot: Shot;
  alt: string;
  /** Above the fold: load eagerly instead of lazily. */
  priority?: boolean;
  className?: string;
}): React.JSX.Element {
  const lang = useLang();
  const dark = useDark();
  const noteId = useId();
  const [active, setActive] = useState<string | null>(null);

  const { width, height, localized, phone, focus } = SHOTS[shot];
  const spots: readonly Spot[] = SHOTS[shot].spots;
  const texts = SPOTS[shot][lang] as Record<string, SpotText>;
  const name = localized ? `app-${shot}-${lang}-${dark ? "dark" : "light"}` : `app-${shot}`;

  const current = spots.find((s) => s.key === active);
  const [left, top, boxWidth, boxHeight] = current?.box ?? [0, 0, 100, 100];
  const toggle = (key: string): void => setActive((now) => (now === key ? null : key));

  return (
    <div
      className="flex flex-col gap-3"
      onKeyDown={(event) => {
        if (event.key === "Escape") setActive(null);
      }}
    >
      <div className={cn("bg-muted overflow-hidden rounded-xl border", className)}>
        <div
          className={cn(
            "relative w-(--w) transition-[margin] duration-300 [--w:100%] motion-reduce:transition-none",
            phone,
          )}
          style={
            {
              "--cx": current ? (left + boxWidth / 2) / 100 : focus,
              marginLeft:
                "clamp(calc(100% - var(--w)), calc(50% - var(--cx) * var(--w)), 0%)",
            } as React.CSSProperties
          }
        >
          <img
            src={FILES[`../assets/screenshots/${name}.webp`]}
            alt={alt}
            width={width}
            height={height}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "auto"}
            decoding="async"
            className="block h-auto w-full"
          />
          {/* Lights the selected area and dims the rest of the picture. */}
          <div
            aria-hidden
            className={cn(
              "pointer-events-none absolute rounded-md transition-all duration-300 motion-reduce:transition-none",
              current
                ? "ring-primary shadow-[0_0_0_200vmax_rgb(0_0_0/0.55)] ring-2"
                : "shadow-[0_0_0_200vmax_rgb(0_0_0/0)]",
            )}
            style={{
              left: `${left}%`,
              top: `${top}%`,
              width: `${boxWidth}%`,
              height: `${boxHeight}%`,
            }}
          />
          {spots.map((spot, i) => (
            <button
              key={spot.key}
              type="button"
              aria-pressed={active === spot.key}
              aria-describedby={noteId}
              aria-label={`${i + 1}: ${texts[spot.key].label}`}
              onClick={() => toggle(spot.key)}
              className="group hover:ring-primary/70 focus-visible:ring-ring absolute cursor-pointer rounded-md outline-none hover:ring-2 focus-visible:ring-2"
              style={{
                left: `${spot.box[0]}%`,
                top: `${spot.box[1]}%`,
                width: `${spot.box[2]}%`,
                height: `${spot.box[3]}%`,
              }}
            >
              <span
                className={cn(
                  "bg-primary text-primary-foreground ring-background absolute flex size-6 -translate-x-1/3 -translate-y-1/3 items-center justify-center rounded-full text-xs font-semibold tabular-nums shadow-md ring-2 transition-transform group-hover:scale-110",
                  active === spot.key && "scale-110",
                )}
                style={{ left: `${spot.dot?.[0] ?? 0}%`, top: `${spot.dot?.[1] ?? 0}%` }}
              >
                {i + 1}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          {spots.map((spot, i) => (
            <button
              key={spot.key}
              type="button"
              aria-pressed={active === spot.key}
              aria-describedby={noteId}
              onClick={() => toggle(spot.key)}
              className={cn(
                "focus-visible:ring-ring inline-flex cursor-pointer items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-sm outline-none focus-visible:ring-2",
                active === spot.key
                  ? "border-primary bg-primary/10 text-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-accent",
              )}
            >
              <span
                className={cn(
                  "flex size-5 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                  active === spot.key
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-foreground",
                )}
              >
                {i + 1}
              </span>
              {texts[spot.key].label}
            </button>
          ))}
        </div>
        <p
          id={noteId}
          aria-live="polite"
          className={cn(
            "min-h-10 text-sm text-pretty",
            current ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {current ? texts[current.key].text : HINT[lang]}
        </p>
      </div>
    </div>
  );
}
