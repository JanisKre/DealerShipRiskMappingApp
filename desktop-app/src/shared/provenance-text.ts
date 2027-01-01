import { boundarySourcesCompared } from "./boundary-review";
import { sourceLabel } from "./natcat-catalog";
import {
  NAT_CAT_API_PROVIDERS,
  type NatCatApiProvider,
} from "./types/evidence";
import type { AnalyzedDealership, RiskEvidence } from "./types";

/**
 * Sources, methods, limitations and boundary notes in the reader's language.
 *
 * The services store these lines in English with every result
 * (`RiskEvidence`, `RiskAssessment.limitations`, `quality.reasons`). This
 * module is the only place that turns a stored line into German, English or
 * French: the window and every report format call `provenanceText`, so the
 * two processes cannot drift apart. `provenance-guard.test.ts` reads the
 * strings out of the services' source and fails when one has no rule here.
 *
 * A line without a rule (an old portfolio, a provider's own text) is shown
 * as it was stored; it never disappears.
 */

export type ProvenanceLocale = "de" | "en" | "fr";

type Groups = Array<string | undefined>;
type Render = (g: Groups, locale: ProvenanceLocale) => string;
/**
 * Text per language. `{1}` is the pattern's first group as stored, `{1:n}`
 * a number, `{1:d}` an ISO date and `{1:t}` a part translated itself.
 * Without `en` the stored English line is shown.
 */
interface Texts {
  de: string;
  en?: string;
  fr: string;
}
type Rule = [pattern: string | RegExp, texts: Texts | Render];

const INTL: Record<ProvenanceLocale, string> = {
  de: "de-DE",
  en: "en-GB",
  fr: "fr-FR",
};

function number(value: string | undefined, locale: ProvenanceLocale): string {
  const n = Number(value);
  return value == null || value.trim() === "" || Number.isNaN(n)
    ? (value ?? "")
    : new Intl.NumberFormat(INTL[locale], { maximumFractionDigits: 2 }).format(
        n,
      );
}

function date(value: string | undefined, locale: ProvenanceLocale): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value)) return value ?? "";
  const day = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(day.getTime())
    ? value
    : day.toLocaleDateString(INTL[locale], {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone: "UTC",
      });
}

/** One wording picked by language, for the rules written as functions. */
function say(
  locale: ProvenanceLocale,
  de: string,
  en: string,
  fr: string,
): string {
  return { de, en, fr }[locale];
}

function fill(template: string, g: Groups, locale: ProvenanceLocale): string {
  return template.replace(
    /\{(\d)(?::([ndt]))?\}/g,
    (_all, index: string, kind?: string) => {
      const value = g[Number(index)];
      if (kind === "n") return number(value, locale);
      if (kind === "d") return date(value, locale);
      if (kind === "t") return provenanceText(value ?? "", locale);
      return value ?? "";
    },
  );
}

/** Display name of a hail provider id ("munichre-lri"), or the id itself. */
function providerName(id: string | undefined): string {
  return (NAT_CAT_API_PROVIDERS as readonly string[]).includes(id ?? "")
    ? sourceLabel(id as NatCatApiProvider)
    : (id ?? "");
}

// --- Building blocks --------------------------------------------------------

/** Features of the site model (boundary/site-model.ts) in words. */
const FEATURES: Record<string, Texts & { en: string }> = {
  borderOfParcel: {
    de: "gemeinsame Grenze",
    en: "shared border",
    fr: "limite commune",
  },
  openBorder: {
    de: "offener Übergang",
    en: "open border",
    fr: "passage ouvert",
  },
  greenBorder: {
    de: "Grünstreifen",
    en: "green strip",
    fr: "bande verte",
  },
  borderUnseen: {
    de: "Übergang nicht sichtbar",
    en: "border not visible",
    fr: "passage non visible",
  },
  thin: {
    de: "berührt nur am Rand",
    en: "touches only at the edge",
    fr: "ne touche que le bord",
  },
  sharedBuilding: {
    de: "gemeinsames Gebäude",
    en: "shared building",
    fr: "bâtiment commun",
  },
  ownBuilding: {
    de: "eigenes Gebäude",
    en: "building of its own",
    fr: "bâtiment propre",
  },
  firstBuilding: {
    de: "erstes Gebäude des Standorts",
    en: "first building of the site",
    fr: "premier bâtiment du site",
  },
  density: {
    de: "Fahrzeugdichte",
    en: "vehicle density",
    fr: "densité de véhicules",
  },
  yard: {
    de: "dichter Stellplatz am Standort",
    en: "dense yard at the site",
    fr: "parc dense près du site",
  },
  lot: {
    de: "durchgehende Fahrzeugreihen",
    en: "connected vehicle rows",
    fr: "rangées de véhicules continues",
  },
  firstLot: {
    de: "erster Fahrzeugbestand des Standorts",
    en: "first vehicle lot of the site",
    fr: "premier parc de véhicules du site",
  },
  unseen: {
    de: "außerhalb des Bildes",
    en: "outside the image",
    fr: "hors de l’image",
  },
  addressSame: {
    de: "gleiche Adresse",
    en: "same address",
    fr: "même adresse",
  },
  addressOther: {
    de: "andere Adresse",
    en: "other address",
    fr: "autre adresse",
  },
  residential: {
    de: "Wohnnutzung",
    en: "residential use",
    fr: "usage résidentiel",
  },
  open: { de: "Freifläche", en: "open land", fr: "terrain ouvert" },
  useUnknown: {
    de: "Nutzung unbekannt",
    en: "use unknown",
    fr: "usage inconnu",
  },
  sliver: {
    de: "sehr kleines Flurstück",
    en: "very small parcel",
    fr: "très petite parcelle",
  },
};

const ROLES: Record<string, Texts & { en: string }> = {
  parcel: {
    de: "ein Flurstück",
    en: "a cadastral parcel",
    fr: "une parcelle cadastrale",
  },
  building: {
    de: "einen Gebäudeumriss",
    en: "a building footprint",
    fr: "l’emprise d’un bâtiment",
  },
  parkingSurface: {
    de: "eine Parkfläche",
    en: "a parking surface",
    fr: "une aire de stationnement",
  },
};

/** Why an image source was chosen (`ImagerySelectionReason`). */
const IMAGE_CHOICE: Record<string, Texts & { en: string }> = {
  newest: {
    de: "neueste ausreichend scharfe Quelle",
    en: "newest source that is sharp enough",
    fr: "source la plus récente assez nette",
  },
  "sharper-within-tolerance": {
    de: "schärfer und kaum älter als die neueste Quelle",
    en: "sharper and hardly older than the newest source",
    fr: "plus nette et à peine plus ancienne que la plus récente",
  },
  "only-option": {
    de: "einzige geeignete Bildquelle",
    en: "only suitable image source",
    fr: "seule source d’image adaptée",
  },
  "no-dated-source": {
    de: "keine Quelle mit Aufnahmedatum",
    en: "no source with a capture date",
    fr: "aucune source datée",
  },
  "no-sharp-source": {
    de: "keine ausreichend scharfe Quelle",
    en: "no source that is sharp enough",
    fr: "aucune source assez nette",
  },
  "undated-state": {
    de: "amtliches Luftbild ohne bekanntes Datum, keine datierte Quelle ist scharf genug",
    en: "official orthophoto without a known date, no dated source is sharp enough",
    fr: "orthophoto officielle sans date connue, aucune source datée n’est assez nette",
  },
  "fixed-provider": {
    de: "in den Einstellungen festgelegte Quelle",
    en: "source fixed in the settings",
    fr: "source fixée dans les réglages",
  },
  "overview-zoom": {
    de: "Übersichtsbild",
    en: "overview image",
    fr: "image d’ensemble",
  },
  "pinned-version": {
    de: "von Hand gewählter Bildstand",
    en: "image version chosen by hand",
    fr: "version d’image choisie à la main",
  },
  "pinned-archive": {
    de: "von Hand gewählter Archivflug",
    en: "archive flight chosen by hand",
    fr: "vol d’archive choisi à la main",
  },
};

const OWN_SOURCE_GAP: Record<string, Texts & { en: string }> = {
  "blank tile, outside its coverage": {
    de: "leeres Bild, außerhalb der Abdeckung",
    en: "blank image, outside its coverage",
    fr: "image vide, hors de la couverture",
  },
  "blank tiles": {
    de: "leere Kacheln",
    en: "blank tiles",
    fr: "tuiles vides",
  },
  "not reachable": {
    de: "nicht erreichbar",
    en: "not reachable",
    fr: "injoignable",
  },
  "HTTP error": {
    de: "Server meldet einen Fehler",
    en: "server answered with an error",
    fr: "le serveur signale une erreur",
  },
  "answer is not an image": {
    de: "Antwort ist kein Bild",
    en: "answer is not an image",
    fr: "la réponse n’est pas une image",
  },
  "image incomplete here": {
    de: "Bild hier unvollständig",
    en: "image incomplete here",
    fr: "image incomplète ici",
  },
};

function word(
  table: Record<string, Texts & { en: string }>,
  key: string | undefined,
  locale: ProvenanceLocale,
): string {
  return table[key ?? ""]?.[locale] ?? key ?? "";
}

/** "borderOfParcel +1.2, lot −0.4" of a boundary decision, in words. */
function featureList(list: string, locale: ProvenanceLocale): string {
  return list
    .split(", ")
    .map((term) => {
      const [, name, sign, size] = /^(\w+) ([+−-])([\d.]+)$/.exec(term) ?? [];
      return name
        ? `${word(FEATURES, name, locale)} ${sign}${number(size, locale)}`
        : term;
    })
    .join(", ");
}

/** Where the site's outline starts: the parcel, or the plot beside a road. */
const START = String.raw`(?:parcel at the point|the plot beside it \((\d+) vehicles\))`;

function startText(
  vehicles: string | undefined,
  locale: ProvenanceLocale,
): string {
  return vehicles == null
    ? say(
        locale,
        "Flurstück am Punkt",
        "parcel at the point",
        "parcelle au point",
      )
    : say(
        locale,
        `das Flurstück daneben (${number(vehicles, locale)} Fahrzeuge)`,
        `the plot beside it (${number(vehicles, locale)} vehicles)`,
        `le terrain voisin (${number(vehicles, locale)} véhicules)`,
      );
}

const HAIL_PARAMETERS_OWN: Texts & { en: string } = {
  de: "Frequenz- und Schadenparameter der Hagel-EAL sind eigene Werte, nicht an Schadendaten kalibriert",
  en: "Hail EAL frequency and severity parameters are own values, not calibrated against loss data",
  fr: "Les paramètres de fréquence et de dommage de l’EAL grêle sont des valeurs propres, non calibrées sur des données de sinistres",
};

/** The vehicle detector behind an evidence source or a detection. */
const DETECTOR: Texts & { en: string } = {
  de: "Fahrzeugerkennung (lokales Erkennungsmodell)",
  en: "Vehicle detection (local detection model)",
  fr: "Détection des véhicules (modèle de détection local)",
};

const AREA_ESTIMATE: Texts & { en: string } = {
  de: "Flächenbasierte Schätzung",
  en: "Area-based estimate",
  fr: "Estimation basée sur la surface",
};

// --- Rules ------------------------------------------------------------------

/** Names of data sources (`RiskEvidence.source`). */
const SOURCES: Rule[] = [
  [
    "Postcode hail zones",
    { de: "PLZ-Hagelzonen", fr: "Zones de grêle par code postal" },
  ],
  ["Hail model", { de: "Hagelmodell", fr: "Modèle grêle" }],
  [
    "No postcode zone, no weather service",
    {
      de: "Keine Zone, kein Wetterdienst",
      en: "No zone, no weather service",
      fr: "Pas de zone, pas de service météo",
    },
  ],
  [
    "Weather service unreachable",
    { de: "Wetterdienst nicht erreichbar", fr: "Service météo injoignable" },
  ],
  [
    "No weather service",
    { de: "Kein Wetterdienst", fr: "Pas de service météo" },
  ],
  ["Open-Meteo", { de: "Open-Meteo", fr: "Open-Meteo" }],
  [
    "MANUAL",
    {
      de: "Manuell gezeichnet",
      en: "Drawn manually",
      fr: "Tracée manuellement",
    },
  ],
  [
    "SYNTHETIC",
    {
      de: "Geschätzte Grenze (Kreis)",
      en: "Estimated boundary (circle)",
      fr: "Limite estimée (cercle)",
    },
  ],
  [
    "ALKIS",
    { de: "ALKIS-Kataster", en: "ALKIS cadastre", fr: "Cadastre ALKIS" },
  ],
  ["OSM", { de: "OpenStreetMap", en: "OpenStreetMap", fr: "OpenStreetMap" }],
  [
    "OVERTURE",
    { de: "Overture Maps", en: "Overture Maps", fr: "Overture Maps" },
  ],
  [
    "AERIAL",
    {
      de: "Luftbild (Fahrzeug-Umriss)",
      en: "Aerial image (vehicle outline)",
      fr: "Image aérienne (contour des véhicules)",
    },
  ],
  [
    "FUSED",
    { de: "Mehrere Quellen", en: "Several sources", fr: "Plusieurs sources" },
  ],
  [
    "ALKIS (state cadastre)",
    {
      de: "ALKIS (Kataster der Länder)",
      fr: "ALKIS (cadastre des Länder)",
    },
  ],
  [
    "ALKIS-Parzellarkarte Bayern (traced)",
    {
      de: "ALKIS-Parzellarkarte Bayern (aus der Karte abgelesen)",
      en: "ALKIS parcel map Bayern (traced)",
      fr: "Carte parcellaire ALKIS de Bavière (tracée d’après la carte)",
    },
  ],
  [
    /^ALKIS-Parzellarkarte Bayern (©.+)$/,
    {
      de: "ALKIS-Parzellarkarte Bayern {1}",
      en: "ALKIS parcel map Bayern {1}",
      fr: "Carte parcellaire ALKIS de Bavière {1}",
    },
  ],
  [
    /^ALKIS \((.+?)\)( ©.+)?$/,
    {
      de: "ALKIS-Kataster {1}{2}",
      en: "ALKIS cadastre {1}{2}",
      fr: "Cadastre ALKIS {1}{2}",
    },
  ],
  [
    "OpenStreetMap / Overpass",
    { de: "OpenStreetMap", en: "OpenStreetMap", fr: "OpenStreetMap" },
  ],
  [
    "Aerial imagery / vehicle detection",
    {
      de: "Luftbild und Fahrzeugerkennung",
      en: "Aerial image and vehicle detection",
      fr: "Image aérienne et détection des véhicules",
    },
  ],
  ["aerial imagery", { de: "Luftbild", fr: "Image aérienne" }],
  ["synthetic estimate", AREA_ESTIMATE],
  ["stub-area-heuristic", AREA_ESTIMATE],
  // The detector names itself after its model file ("dealer_vehicles ONNX").
  [/^(?:dealer_vehicles|yolov\w+)(?: ONNX)?$/, DETECTOR],
  [
    /^(.+) ONNX$/,
    {
      de: "Fahrzeugerkennung (lokales Modell „{1}“)",
      en: "Vehicle detection (local model “{1}”)",
      fr: "Détection des véhicules (modèle local « {1} »)",
    },
  ],
  [
    new RegExp(`^(${NAT_CAT_API_PROVIDERS.join("|")})$`),
    (g) => providerName(g[1]),
  ],
  // Product names of the hail providers are the same in every language.
  [
    new RegExp(
      `^(${NAT_CAT_API_PROVIDERS.map((id) => sourceLabel(id).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$`,
    ),
    (g) => g[1] ?? "",
  ],
];

/** How a value was obtained (`RiskEvidence.method`). */
const METHODS: Rule[] = [
  [
    /^(.*); anchor: (.+)$/,
    {
      de: "{1:t}; Ankerpunkt: {2:t}",
      en: "{1:t}; anchor point: {2:t}",
      fr: "{1:t} ; point d’ancrage : {2:t}",
    },
  ],
  [
    /^official house coordinate \((.+)\)$/,
    {
      de: "amtliche Hauskoordinate ({1})",
      fr: "coordonnée officielle du bâtiment ({1})",
    },
  ],
  [
    /^(.*), roof mask \((.+)\)$/,
    {
      de: "{1:t}; Dächer ausgenommen ({2:t})",
      en: "{1:t}; roofs left out ({2:t})",
      fr: "{1:t} ; toits exclus ({2:t})",
    },
  ],
  [
    /^(?:OSM buildings|BKG buildings|ALKIS buildings [^+]+)(?: \+ (?:OSM buildings|BKG buildings|ALKIS buildings [^+]+))*$/,
    (g, locale) =>
      (g[0] ?? "")
        .split(" + ")
        .map((part) =>
          part
            .replace(
              /^OSM buildings$/,
              say(locale, "OSM-Gebäude", "OSM buildings", "bâtiments OSM"),
            )
            .replace(
              /^BKG buildings$/,
              say(locale, "BKG-Gebäude", "BKG buildings", "bâtiments BKG"),
            )
            .replace(
              /^ALKIS buildings (.+)$/,
              say(
                locale,
                "ALKIS-Gebäude $1",
                "ALKIS buildings $1",
                "bâtiments ALKIS $1",
              ),
            ),
        )
        .join(" + "),
  ],
  [
    /^cascade stage 1: cadastral parcels of the site \(site model\)$/,
    {
      de: "Flurstücke des Betriebsgeländes (Standortmodell)",
      en: "cadastral parcels of the site (site model)",
      fr: "parcelles cadastrales du site (modèle de site)",
    },
  ],
  [
    "cascade stage 1: cadastral parcels holding the vehicle lot",
    {
      de: "Flurstücke mit den erkannten Fahrzeugen",
      en: "parcels holding the detected vehicles",
      fr: "parcelles contenant les véhicules détectés",
    },
  ],
  [
    "cascade stage 2: outline of the detected vehicle lot",
    {
      de: "Umriss der erkannten Fahrzeuge",
      en: "outline of the detected vehicles",
      fr: "contour des véhicules détectés",
    },
  ],
  [
    "cascade stage 3: car-dealer area at the point",
    {
      de: "Händlerfläche aus OpenStreetMap",
      en: "dealer area from OpenStreetMap",
      fr: "zone de concession issue d’OpenStreetMap",
    },
  ],
  [
    "cascade stage 4: cadastral parcel containing the point",
    {
      de: "Flurstück am Punkt",
      en: "parcel at the point",
      fr: "parcelle au point",
    },
  ],
  [
    "cascade stage 4: cadastral parcels at the point, no vehicle lot seen",
    {
      de: "Flurstücke am Punkt, kein Fahrzeugbestand erkannt",
      en: "cadastral parcels at the point, no dealership lot seen",
      fr: "parcelles cadastrales au point, aucun parc de véhicules détecté",
    },
  ],
  [
    "synthetic radius fallback",
    {
      de: "Geschätzte Grenze (Kreis um den Adresspunkt)",
      en: "Estimated boundary (circle around the address point)",
      fr: "Limite estimée (cercle autour du point d’adresse)",
    },
  ],
  [
    "geospatial boundary lookup",
    {
      de: "Geodatenbasierte Grenzermittlung",
      en: "Geospatial boundary lookup",
      fr: "Recherche géospatiale de limite",
    },
  ],
  [
    /^Parcels selected by hand in the boundary editor(?:; addresses added: (.+))?$/,
    (g, locale) =>
      say(
        locale,
        "Flurstücke im Grenzeditor von Hand gewählt",
        "Parcels selected by hand in the boundary editor",
        "Parcelles choisies à la main dans l’éditeur de limite",
      ) +
      (g[1]
        ? say(
            locale,
            `; ergänzte Adressen: ${g[1]}`,
            `; addresses added: ${g[1]}`,
            ` ; adresses ajoutées : ${g[1]}`,
          )
        : ""),
  ],
  [/^area-based (?:vehicle )?estimate$/, AREA_ESTIMATE],
  [
    "aerial object detection",
    {
      de: "Objekterkennung im Luftbild",
      en: "Aerial object detection",
      fr: "Détection d’objets sur image aérienne",
    },
  ],
  [
    "no image available",
    { de: "kein Luftbild verfügbar", fr: "aucune image disponible" },
  ],
  [
    /^sliding-window (?:oriented )?aerial vehicle detection at ([\d.]+) m\/px.*$/,
    {
      de: "Fahrzeuge im Luftbild erkannt; das Bild wird dafür auf {1:n} m pro Pixel umgerechnet",
      en: "Vehicles detected in the aerial image, resampled to {1:n} m per pixel for this",
      fr: "Véhicules détectés sur l’image aérienne, rééchantillonnée pour cela à {1:n} m par pixel",
    },
  ],
  [
    "hail events per year at the lot from a storm catalogue, by lot size",
    {
      de: "Hagelereignisse pro Jahr am Standort aus einem Sturmkatalog, nach Platzgröße",
      fr: "événements de grêle par an sur le site d’après un catalogue de tempêtes, selon la taille du parc",
    },
  ],
  [
    "postcode hail-zone lookup",
    {
      de: "Hagelzonen-Abfrage per PLZ",
      fr: "recherche de la zone de grêle par code postal",
    },
  ],
  [
    "hail zone estimated from weather-based hail score",
    {
      de: "Hagelzone aus wetterbasiertem Hagel-Score geschätzt",
      fr: "zone de grêle estimée à partir du score grêle météo",
    },
  ],
  [
    "hail zone from a neutral placeholder score: no postcode zone and no weather data",
    {
      de: "Hagelzone aus neutralem Platzhalterwert: keine PLZ-Zone und keine Wetterdaten",
      fr: "zone de grêle issue d’une valeur neutre : pas de zone par code postal ni de données météo",
    },
  ],
  [
    "92-day weather window with screening proxies",
    {
      de: "92-Tage-Wetterfenster mit Screening-Näherungen",
      fr: "Fenêtre météo de 92 jours avec approximations de présélection",
    },
  ],
  [
    "summer half-year CAPE frequency with screening proxies",
    {
      de: "Häufigkeit gewittertauglicher Wetterlagen über feste Sommerhalbjahre (April–September) mit Screening-Näherungen",
      en: "Thunderstorm-potential frequency (CAPE) over fixed summer half-years (April–September) with screening proxies",
      fr: "Fréquence du potentiel orageux (CAPE) sur des semestres d’été fixes (avril–septembre) avec approximations de présélection",
    },
  ],
  [
    "no postcode hail zone, no weather service: neutral placeholder",
    {
      de: "Keine PLZ-Hagelzone, kein Wetterdienst: neutraler Platzhalter",
      en: "No postcode hail zone, no weather service: neutral placeholder",
      fr: "Pas de zone de grêle par code postal, pas de service météo : valeur neutre",
    },
  ],
  [
    "neutral placeholder after a failed weather lookup",
    {
      de: "neutraler Platzhalter nach fehlgeschlagener Wetterabfrage",
      fr: "valeur neutre après l’échec de la requête météo",
    },
  ],
  [
    "selected hail source failed; screening model used instead",
    {
      de: "gewählte Hagelquelle ausgefallen; stattdessen Screening-Modell verwendet",
      fr: "échec de la source de grêle choisie ; modèle de présélection utilisé à la place",
    },
  ],
  [
    /^(.+) API location lookup$/,
    {
      de: "Standortabfrage bei {1}",
      en: "Location lookup at {1}",
      fr: "Requête par site auprès de {1}",
    },
  ],
];

/** What limits a value (`limitations`). */
const LIMITATIONS: Rule[] = [
  [
    /^Risk model (.+) is a screening model$/,
    {
      de: "Risikomodell {1} ist ein Screening-Modell",
      fr: "Le modèle de risque {1} est un modèle de présélection",
    },
  ],
  [
    "Hazard values are location-level proxies and should be validated before underwriting decisions",
    {
      de: "Gefahrenwerte sind standortbezogene Näherungen und sollten vor Underwriting-Entscheidungen geprüft werden",
      fr: "Les valeurs d’aléa sont des approximations locales à valider avant toute décision de souscription",
    },
  ],
  [
    "Not a catastrophe-model or engineering assessment",
    {
      de: "Kein Katastrophenmodell und keine ingenieurtechnische Bewertung",
      fr: "Ni modèle de catastrophe ni évaluation technique",
    },
  ],
  [
    "Postcode hail zone describes regional hazard, not the individual site",
    {
      de: "Die PLZ-Hagelzone beschreibt die regionale Gefährdung, nicht den einzelnen Standort",
      fr: "La zone de grêle par code postal décrit l’aléa régional, pas le site individuel",
    },
  ],
  [
    "Open-Meteo free API: non-commercial use only; data CC BY 4.0",
    {
      de: "Kostenlose Open-Meteo-API nur für nicht-kommerzielle Nutzung; Daten CC BY 4.0",
      fr: "API gratuite Open-Meteo : usage non commercial uniquement ; données CC BY 4.0",
    },
  ],
  [
    "Open-Meteo customer API (commercial licence); data CC BY 4.0",
    {
      de: "Open-Meteo-Kunden-API (kommerzielle Lizenz); Daten CC BY 4.0",
      fr: "API client Open-Meteo (licence commerciale) ; données CC BY 4.0",
    },
  ],
  [
    "Hail score is a neutral placeholder, not an estimate: the site has no postcode hail zone and the weather service is switched off",
    {
      de: "Der Hagelwert ist ein neutraler Platzhalter, keine Schätzung: Der Standort hat keine PLZ-Hagelzone und der Wetterdienst ist abgeschaltet.",
      en: "The hail score is a neutral placeholder, not an estimate: the site has no postcode hail zone and the weather service is switched off.",
      fr: "La valeur de grêle est une valeur neutre, pas une estimation : le site n’a pas de zone de grêle par code postal et le service météo est désactivé.",
    },
  ],
  [
    "Live weather lookup failed; using conservative neutral defaults",
    {
      de: "Wetterabfrage fehlgeschlagen; es gelten neutrale Vorgabewerte",
      en: "Weather lookup failed; neutral default values apply",
      fr: "Échec de la requête météo ; des valeurs neutres par défaut s’appliquent",
    },
  ],
  [
    "Hail zone estimated from weather data; no postcode hail zone available",
    {
      de: "Hagelzone aus Wetterdaten geschätzt; keine PLZ-Hagelzone verfügbar",
      fr: "Zone de grêle estimée à partir des données météo ; aucune zone de grêle par code postal disponible",
    },
  ],
  [
    "Hail zone is a neutral placeholder, not an estimate: no postcode hail zone and the weather service is switched off",
    {
      de: "Die Hagelzone ist ein neutraler Platzhalter, keine Schätzung: Es gibt keine PLZ-Hagelzone und der Wetterdienst ist ausgeschaltet.",
      en: "The hail zone is a neutral placeholder, not an estimate: there is no postcode hail zone and the weather service is switched off.",
      fr: "La zone de grêle est une valeur neutre de remplacement, pas une estimation : il n’y a pas de zone par code postal et le service météo est désactivé.",
    },
  ],
  [
    "Hail zone is a neutral placeholder, not an estimate: no postcode hail zone and the weather service could not be reached",
    {
      de: "Die Hagelzone ist ein neutraler Platzhalter, keine Schätzung: Es gibt keine PLZ-Hagelzone und der Wetterdienst war nicht erreichbar.",
      en: "The hail zone is a neutral placeholder, not an estimate: there is no postcode hail zone and the weather service could not be reached.",
      fr: "La zone de grêle est une valeur neutre de remplacement, pas une estimation : il n’y a pas de zone par code postal et le service météo était injoignable.",
    },
  ],
  [
    "Hail EAL frequency and severity parameters are uncalibrated placeholders",
    {
      de: "Frequenz- und Schadenparameter der Hagel-EAL sind unkalibrierte Platzhalter",
      fr: "Les paramètres de fréquence et de dommage de l’EAL grêle sont des valeurs provisoires non calibrées",
    },
  ],
  [
    "Hail EAL frequency and severity are default values from a postcode loss table (price level 2025) whose data source is not documented; not confirmed as calibrated",
    {
      de: "Häufigkeit und Schadenhöhe der Hagel-EAL sind Standardwerte aus einer PLZ-Schadentabelle (Preisstand 2025), deren Datenquelle nicht dokumentiert ist; nicht als kalibriert bestätigt",
      fr: "La fréquence et le dommage de l’EAL grêle sont des valeurs par défaut issues d’un tableau de sinistres par code postal (niveau de prix 2025) dont la source de données n’est pas documentée ; non confirmées comme calibrées",
    },
  ],
  [
    "Hail EAL frequency, class shares and loss amounts come from the installed hail model; the frequency counts events at the lot, the loss amounts are averages over all vehicles on it",
    {
      de: "Häufigkeit, Klassenanteile und Schadenhöhen der Hagel-EAL stammen aus dem installierten Hagelmodell; die Häufigkeit zählt Ereignisse am Standort, die Schadenhöhen sind Mittelwerte über alle Fahrzeuge auf dem Gelände",
      fr: "La fréquence, les parts de classes et les dommages de l’EAL grêle proviennent du modèle grêle installé ; la fréquence compte les événements sur le site, les dommages sont des moyennes sur tous les véhicules du parc",
    },
  ],
  [
    "The hail model rests on a short radar record; regional differences are uncertain",
    {
      de: "Das Hagelmodell beruht auf einer kurzen Radarreihe; regionale Unterschiede sind unsicher",
      fr: "Le modèle grêle repose sur une série radar courte ; les différences régionales sont incertaines",
    },
  ],
  [
    "Hail frequency is the postcode's average damage rate per vehicle, not a rate for vehicles on a dealer's lot",
    {
      de: "Die Hagelhäufigkeit ist die mittlere Schadenrate je Fahrzeug in der Postleitzahl, keine Rate für Fahrzeuge auf einem Händlergelände",
      fr: "La fréquence de grêle est le taux moyen de dommage par véhicule du code postal, pas un taux pour les véhicules d’un parc de concessionnaire",
    },
  ],
  [
    "The hail frequency of this site is an unchanged default value whose data source is not documented",
    {
      de: "Die Hagelhäufigkeit dieses Standorts ist ein unveränderter Standardwert, dessen Datenquelle nicht dokumentiert ist",
      fr: "La fréquence de grêle de ce site est une valeur par défaut inchangée dont la source de données n’est pas documentée",
    },
  ],
  [
    "The shares of the hail damage classes are unchanged default values whose data source is not documented",
    {
      de: "Die Anteile der Hagel-Schadenklassen sind unveränderte Standardwerte, deren Datenquelle nicht dokumentiert ist",
      fr: "Les parts des classes de dommage de grêle sont des valeurs par défaut inchangées dont la source de données n’est pas documentée",
    },
  ],
  [
    "The hail loss amounts are unchanged default values whose data source is not documented",
    {
      de: "Die Hagel-Schadenhöhen sind unveränderte Standardwerte, deren Datenquelle nicht dokumentiert ist",
      fr: "Les montants de dommage de grêle sont des valeurs par défaut inchangées dont la source de données n’est pas documentée",
    },
  ],
  [
    /^Hail EAL frequency and severity parameters are own values, not calibrated against loss data( \(.+\))?$/,
    {
      de: `${HAIL_PARAMETERS_OWN.de}{1}`,
      en: `${HAIL_PARAMETERS_OWN.en}{1}`,
      fr: `${HAIL_PARAMETERS_OWN.fr}{1}`,
    },
  ],
  [
    /^Hail EAL parameters calibrated: (.+)$/,
    {
      de: "Frequenz- und Schadenparameter der Hagel-EAL sind kalibriert: {1:t}",
      en: "Hail EAL frequency and severity parameters are calibrated: {1}",
      fr: "Les paramètres de fréquence et de dommage de l’EAL grêle sont calibrés : {1:t}",
    },
  ],
  [
    "source not stated",
    { de: "Quelle nicht angegeben", fr: "source non indiquée" },
  ],
  [
    "Hail EAL vehicle count derived from the declared asset value",
    {
      de: "Fahrzeugzahl der Hagel-EAL aus dem angegebenen Wert aus dem Import abgeleitet",
      en: "Hail EAL vehicle count derived from the declared value from the import",
      fr: "Nombre de véhicules de l’EAL grêle déduit de la valeur déclarée à l’import",
    },
  ],
  [
    /^Stock snapshot not typical: .* may (overstate|understate) typical stock.*$/,
    (g, locale) =>
      g[1] === "overstate"
        ? say(
            locale,
            "Das ausgewertete Bild zeigt mehr Fahrzeuge als üblich; die Hagel-EAL liegt eher zu hoch.",
            "The analyzed image shows more vehicles than usual; the hail EAL is rather too high.",
            "L’image analysée montre plus de véhicules que d’habitude ; l’EAL grêle est plutôt trop élevée.",
          )
        : say(
            locale,
            "Das ausgewertete Bild zeigt weniger Fahrzeuge als üblich; die Hagel-EAL liegt eher zu niedrig.",
            "The analyzed image shows fewer vehicles than usual; the hail EAL is rather too low.",
            "L’image analysée montre moins de véhicules que d’habitude ; l’EAL grêle est plutôt trop basse.",
          ),
  ],
  // The German wording is how results stored before 21 Dec 2026 phrase it.
  [
    /^(.+?)(?: provides hazard classes\/scores only; without frequency or loss data the EAL remains a screening model| liefert Hazard-Klassen\/Scores; die EAL bleibt ohne Frequenz- oder Verlustdaten ein Screening-Modell)$/,
    (g, locale) => {
      const provider = providerName(g[1]);
      return say(
        locale,
        `${provider} liefert nur Hazard-Klassen/Scores; die EAL bleibt ohne Frequenz- oder Verlustdaten ein Screening-Modell`,
        `${provider} provides hazard classes/scores only; without frequency or loss data the EAL remains a screening model`,
        `${provider} ne fournit que des classes/scores d’aléa ; sans données de fréquence ou de sinistres, l’EAL reste un modèle de présélection`,
      );
    },
  ],
  [
    /^Selected hail source (\S+) failed \((.+)\); the screening model scored hail instead$/,
    (g, locale) => {
      const provider = providerName(g[1]);
      const reason = provenanceText(g[2] ?? "", locale);
      return say(
        locale,
        `Die gewählte Hagelquelle ${provider} ist ausgefallen (${reason}); stattdessen hat das Screening-Modell den Hagel bewertet`,
        `The selected hail source ${provider} failed (${reason}); the screening model scored hail instead`,
        `La source de grêle choisie, ${provider}, a échoué (${reason}) ; le modèle de présélection a évalué la grêle à la place`,
      );
    },
  ],
  [
    /^(?:\S+ is )?not connected$/,
    { de: "nicht verbunden", en: "not connected", fr: "non connectée" },
  ],
  [
    "lookup failed",
    { de: "Abfrage fehlgeschlagen", fr: "échec de la requête" },
  ],
  [
    "answer without a hail value",
    { de: "Antwort ohne Hagelwert", fr: "réponse sans valeur de grêle" },
  ],
  [
    /^(?:.+ )?request failed(?: \((\d+)\))?$/,
    (g, locale) =>
      say(
        locale,
        "Anfrage fehlgeschlagen",
        "request failed",
        "échec de la requête",
      ) + (g[1] ? ` (${g[1]})` : ""),
  ],
  [
    /^.+ request timed out$/,
    {
      de: "Zeitüberschreitung der Anfrage",
      en: "request timed out",
      fr: "délai de la requête dépassé",
    },
  ],
  [
    /^.+ API key is not configured$/,
    {
      de: "kein API-Schlüssel hinterlegt",
      en: "no API key stored",
      fr: "aucune clé API enregistrée",
    },
  ],
  [
    /^.+ endpoint answered with a redirect; enter the final HTTPS address$/,
    {
      de: "der Endpunkt leitet auf eine andere Adresse um",
      en: "the endpoint redirects to another address",
      fr: "le point d’accès redirige vers une autre adresse",
    },
  ],
  [
    "Provider response is normalized; policy terms, deductibles and vulnerability curves remain outside this adapter",
    {
      de: "Die Antwort des Anbieters ist vereinheitlicht; Vertragsbedingungen, Selbstbehalte und Schadenkurven sind darin nicht enthalten",
      en: "The provider's answer is normalised; policy terms, deductibles and vulnerability curves are not part of it",
      fr: "La réponse du fournisseur est normalisée ; conditions du contrat, franchises et courbes de vulnérabilité n’y figurent pas",
    },
  ],
  // Boundary
  [
    "Synthetic lot boundary used",
    {
      de: "Geschätzte Grenze (Kreis) verwendet",
      en: "Estimated boundary (circle) used",
      fr: "Limite estimée (cercle) utilisée",
    },
  ],
  [
    "Manual boundary review recommended",
    {
      de: "Manuelle Prüfung der Grenze empfohlen",
      fr: "Vérification manuelle de la limite recommandée",
    },
  ],
  [
    "Boundary requires review before underwriting use",
    {
      de: "Die Grenze der Betriebsfläche muss vor der Underwriting-Nutzung geprüft werden",
      fr: "La limite doit être vérifiée avant son utilisation en souscription",
    },
  ],
  [
    "Boundary sources do not sufficiently agree",
    {
      de: "Grenzquellen stimmen nicht ausreichend überein",
      fr: "Les sources de limites ne concordent pas suffisamment",
    },
  ],
  [
    /^Boundary confirmed by visual review on (\d{4}-\d{2}-\d{2}), not a cadastral survey$/,
    {
      de: "Grenze am {1:d} visuell bestätigt, keine Katastervermessung",
      en: "Boundary visually confirmed on {1:d}, not a cadastral survey",
      fr: "Limite confirmée visuellement le {1:d}, pas un levé cadastral",
    },
  ],
  [
    /^Boundary represents (.+), not a confirmed operational lot$/,
    (g, locale) => {
      const role = word(ROLES, g[1], locale);
      return say(
        locale,
        `Grenze beschreibt ${role}, nicht das bestätigte Betriebsgelände`,
        `Boundary represents ${role}, not a confirmed operational lot`,
        `La limite décrit ${role}, et non le site opérationnel confirmé`,
      );
    },
  ],
  [
    "Automatic boundary candidate; verify coverage before underwriting",
    {
      de: "Automatisch ermittelte Grenze; vor der Zeichnung prüfen, ob sie das Gelände abdeckt",
      en: "Automatic boundary; check before underwriting that it covers the lot",
      fr: "Limite déterminée automatiquement ; vérifier avant la souscription qu’elle couvre le terrain",
    },
  ],
  [
    "Parcels follow legal lines; part of a parcel may belong to another use",
    {
      de: "Flurstücke sind Vermessungseinheiten; ein Teil eines Flurstücks kann anders genutzt sein, und wem es gehört, sagen sie nicht",
      en: "Parcels are units of the land survey; part of one may be in another use, and they do not say who owns it",
      fr: "Les parcelles sont des unités d’arpentage ; une partie peut avoir un autre usage, et elles n’indiquent pas le propriétaire",
    },
  ],
  [
    "Which neighbouring parcels belong to the site is an estimate from the image and the cadastre, not ownership",
    {
      de: "Welche Nachbarflurstücke zum Betrieb gehören, ist aus Luftbild und Kataster geschätzt, kein Eigentumsnachweis",
      fr: "L’appartenance des parcelles voisines au site est estimée d’après l’image et le cadastre, ce n’est pas une preuve de propriété",
    },
  ],
  [
    "A building standing across a parcel line is included whole when most of it is on the chosen parcels",
    {
      de: "Ein Gebäude über einer Flurstücksgrenze zählt ganz dazu, wenn es überwiegend auf den gewählten Flurstücken steht",
      fr: "Un bâtiment à cheval sur une limite de parcelle est inclus en entier s’il se trouve en majeure partie sur les parcelles retenues",
    },
  ],
  [
    "Vehicles hidden by trees or shadow are not seen",
    {
      de: "Fahrzeuge unter Bäumen oder im Schatten werden nicht erkannt",
      fr: "Les véhicules cachés par des arbres ou l’ombre ne sont pas vus",
    },
  ],
  [
    "No vehicle lot seen at the point; the parcels are a legal unit, not the operational lot",
    {
      de: "Kein Fahrzeugbestand am Punkt erkannt; die Flurstücke sind Vermessungseinheiten, nicht das Betriebsgelände",
      en: "No vehicle lot seen at the point; the parcels are units of the land survey, not the operating area",
      fr: "Aucun parc de véhicules vu au point ; les parcelles sont des unités d’arpentage, pas le terrain d’exploitation",
    },
  ],
  [
    "Parcels read from the Bayern parcel map, good to about half a metre; a building can split or shift a plot",
    {
      de: "Flurstücke aus der bayerischen Parzellarkarte abgelesen, auf etwa einen halben Meter genau; ein Gebäude kann ein Flurstück teilen oder verschieben",
      fr: "Parcelles lues sur la carte parcellaire de Bavière, précises à environ un demi-mètre ; un bâtiment peut diviser ou décaler une parcelle",
    },
  ],
  [
    "Parcels of the open cadastre services, a screening aid, not the certified record of the Kataster office.",
    {
      de: "Flurstücke aus den offenen Katasterdiensten, eine Hilfe fürs Screening, kein beglaubigter Auszug des Katasteramts",
      fr: "Parcelles des services cadastraux ouverts, une aide à la présélection, pas un extrait certifié du cadastre",
    },
  ],
  [
    "Bayern: parcels traced from the parcel map, good to about half a metre.",
    {
      de: "Bayern: Flurstücke aus der Parzellarkarte abgelesen, auf etwa einen halben Meter genau",
      fr: "Bavière : parcelles tracées d’après la carte parcellaire, précises à environ un demi-mètre",
    },
  ],
  [
    "Outline of the vehicles seen, not a surveyed boundary",
    {
      de: "Umriss der erkannten Fahrzeuge, keine vermessene Grenze",
      fr: "Contour des véhicules vus, pas une limite arpentée",
    },
  ],
  [
    "Buildings are included only where the vehicles surround them; empty yards are not",
    {
      de: "Gebäude zählen nur dazu, wo Fahrzeuge sie umgeben; leere Höfe nicht",
      fr: "Les bâtiments ne sont inclus que là où les véhicules les entourent ; les cours vides ne le sont pas",
    },
  ],
  [
    "No building footprints here: showroom, workshop and empty areas without vehicles are not included",
    {
      de: "Keine Gebäudeumrisse verfügbar: Ausstellungsraum, Werkstatt und leere Flächen ohne Fahrzeuge fehlen",
      fr: "Pas d’emprises de bâtiments ici : hall d’exposition, atelier et surfaces vides sans véhicules ne sont pas inclus",
    },
  ],
  [
    "Drawn by OSM mappers; completeness varies by region",
    {
      de: "Von OpenStreetMap-Freiwilligen gezeichnet; die Vollständigkeit ist je Region verschieden",
      en: "Drawn by OpenStreetMap volunteers; completeness varies by region",
      fr: "Dessiné par des bénévoles d’OpenStreetMap ; l’exhaustivité varie selon la région",
    },
  ],
  [
    "Area is named differently from the dealership",
    {
      de: "Die Fläche trägt einen anderen Namen als das Autohaus",
      fr: "La zone porte un autre nom que la concession",
    },
  ],
  // Vehicle count
  [
    "Vehicle count is estimated; install the detector model",
    {
      de: "Fahrzeugzahl ist geschätzt; Erkennungsmodell installieren",
      en: "Vehicle count is estimated; install the detection model",
      fr: "Le nombre de véhicules est estimé ; installer le modèle de détection",
    },
  ],
  [
    "Vehicle exposure is estimated because no ML model is installed",
    {
      de: "Fahrzeug-Exposure ist geschätzt, da kein Erkennungsmodell installiert ist",
      en: "Vehicle exposure is estimated because no detection model is installed",
      fr: "L’exposition des véhicules est estimée, car aucun modèle de détection n’est installé",
    },
  ],
  [
    "No ML model installed; count is not a detection",
    {
      de: "Kein Erkennungsmodell installiert; die Zahl ist keine Zählung",
      en: "No detection model installed; the figure is not a count",
      fr: "Aucun modèle de détection installé ; le chiffre n’est pas un comptage",
    },
  ],
  [
    "Custom vehicle model, not the app's release model; not verified",
    {
      de: "Eigenes Modell, nicht geprüft",
      en: "Own model, not verified",
      fr: "Modèle personnel, non vérifié",
    },
  ],
  [
    "General aerial vehicle model, not trained on dealerships; it counted 12 % too few vehicles on 60 German test sites",
    {
      de: "Allgemeines Luftbildmodell, nicht für Autohäuser trainiert; zählte auf 60 deutschen Teststandorten 12 % zu wenig Fahrzeuge",
      en: "General aerial model, not trained on dealerships; it counted 12 % too few vehicles on 60 German test sites",
      fr: "Modèle aérien généraliste, non entraîné sur des concessions ; il a compté 12 % de véhicules en moins sur 60 sites de test allemands",
    },
  ],
  [
    "No aerial image was available for inference",
    {
      de: "Für die Erkennung lag kein Luftbild vor",
      en: "No aerial image was available for the detection",
      fr: "Aucune image aérienne n’était disponible pour la détection",
    },
  ],
  [
    /^Only (\d+) % of the place has an image, too little to count vehicles on$/,
    {
      de: "Nur für {1:n} % des Ortes gibt es ein Bild; das reicht nicht, um Fahrzeuge zu zählen",
      en: "Only {1:n}% of the place has an image; that is too little to count vehicles on",
      fr: "Une image n’existe que pour {1:n} % du lieu ; c’est trop peu pour compter les véhicules",
    },
  ],
  [
    "No vehicles found, but part of the image around the site is missing; not a count of 0",
    {
      de: "Keine Fahrzeuge gefunden, aber ein Teil des Bildes um den Standort fehlt; das ist keine Zählung mit dem Ergebnis 0",
      en: "No vehicles found, but part of the image around the site is missing; this is not a count of 0",
      fr: "Aucun véhicule trouvé, mais une partie de l’image autour du site manque ; ce n’est pas un comptage égal à 0",
    },
  ],
  [
    "Accuracy depends on imagery resolution and capture date",
    {
      de: "Die Genauigkeit hängt von Bildauflösung und Aufnahmedatum ab",
      fr: "La précision dépend de la résolution et de la date de l’image",
    },
  ],
  [
    "Screening estimate of vehicles visible on the capture date, not a current stock count",
    {
      de: "Screening-Schätzung der am Aufnahmetag sichtbaren Fahrzeuge, keine aktuelle Bestandszählung",
      fr: "Estimation des véhicules visibles le jour de la prise de vue, pas un inventaire actuel",
    },
  ],
  [
    "Fine-tuned on a limited set of German dealership sites; validate on new regions before relying on counts",
    {
      de: "Das Erkennungsmodell ist auf einer begrenzten Zahl deutscher Autohäuser trainiert; in neuen Regionen die Zählung erst prüfen",
      en: "The detection model is trained on a limited set of German dealership sites; check counts in new regions first",
      fr: "Le modèle de détection est entraîné sur un nombre limité de concessions allemandes ; vérifier d’abord les comptages dans de nouvelles régions",
    },
  ],
  [
    "Model trained on drone video, not nadir orthophotos; dense parking rows may be under-counted",
    {
      de: "Das Modell ist auf Drohnenvideos trainiert, nicht auf senkrechten Luftbildern; dichte Parkreihen können zu niedrig gezählt sein",
      fr: "Modèle entraîné sur des vidéos de drone, pas sur des orthophotos ; les rangées serrées peuvent être sous-comptées",
    },
  ],
  [
    /^Imagery resolution ([\d.]+) m\/px is coarser than the detector supports \(≤ ([\d.]+) m\/px\); the vehicle count is likely too low$/,
    {
      de: "Die Bildauflösung von {1:n} m pro Pixel ist gröber, als die Erkennung verträgt (höchstens {2:n} m); die Fahrzeugzahl ist wahrscheinlich zu niedrig",
      en: "The image resolution of {1:n} m per pixel is coarser than the detection supports (at most {2:n} m); the vehicle count is likely too low",
      fr: "La résolution de l’image ({1:n} m par pixel) est plus grossière que ce que la détection supporte (au plus {2:n} m) ; le nombre de véhicules est probablement trop bas",
    },
  ],
  [
    /^Resolution of the custom imagery source is not stated; on imagery coarser than ([\d.]+) m\/px the vehicle count is likely too low$/,
    {
      de: "Die Auflösung der eigenen Bildquelle ist nicht angegeben; bei Bildern gröber als {1:n} m pro Pixel ist die Fahrzeugzahl wahrscheinlich zu niedrig",
      en: "The resolution of the own image source is not stated; on images coarser than {1:n} m per pixel the vehicle count is likely too low",
      fr: "La résolution de la source d’image propre n’est pas indiquée ; sur des images plus grossières que {1:n} m par pixel, le nombre de véhicules est probablement trop bas",
    },
  ],
  [
    "Image from the state service's second endpoint; its capture date comes from the flight index and can differ from the image shown",
    {
      de: "Das Bild kommt vom zweiten Zugang des Landesdienstes; das Aufnahmedatum stammt aus dem Verzeichnis der amtlichen Bildflüge und kann vom gezeigten Bild abweichen",
      en: "The image comes from the second endpoint of the state service; its capture date is taken from the index of official survey flights and can differ from the image shown",
      fr: "L’image vient du second accès du service du Land ; la date de prise de vue provient de l’index des vols officiels et peut différer de l’image affichée",
    },
  ],
  [
    "Capture date unknown: the index of official survey flights did not answer; the state service was chosen by location",
    {
      de: "Aufnahmedatum unbekannt: Das Verzeichnis der amtlichen Bildflüge hat nicht geantwortet; der Landesdienst wurde nach der Lage gewählt",
      en: "Capture date unknown: the index of official survey flights did not answer; the state service was chosen by location",
      fr: "Date de prise de vue inconnue : l’index des vols officiels n’a pas répondu ; le service du Land a été choisi d’après l’emplacement",
    },
  ],
  [
    /^Image captured at z(\d+) instead of the chosen z(\d+) \(fewer than half its tiles loaded\); vehicles are harder to recognise and the count may be too low$/,
    {
      de: "Das Bild wurde gröber geladen als gewählt, weil weniger als die Hälfte der Kacheln ankam; Fahrzeuge sind schwerer zu erkennen, die Zahl kann zu niedrig sein",
      en: "The image was loaded coarser than chosen because fewer than half its tiles arrived; vehicles are harder to recognise and the count may be too low",
      fr: "L’image a été chargée moins finement que prévu, car moins de la moitié des tuiles est arrivée ; les véhicules sont plus difficiles à reconnaître et le nombre peut être trop bas",
    },
  ],
  [
    /^(\d+) of (\d+) image tiles missing \((\d+) % of the image\); the vehicle count is likely too low where the image is missing$/,
    {
      de: "{3:n} % des Bildes fehlen ({1:n} von {2:n} Kacheln); wo das Bild fehlt, ist die Fahrzeugzahl wahrscheinlich zu niedrig",
      en: "{3:n} % of the image is missing ({1:n} of {2:n} tiles); the vehicle count is likely too low where the image is missing",
      fr: "{3:n} % de l’image manquent ({1:n} tuiles sur {2:n}) ; là où l’image manque, le nombre de véhicules est probablement trop bas",
    },
  ],
  // Stored by versions up to 0.8.2.
  [
    /^(\d+) of (\d+) image tiles missing \(filled grey\); vehicles there are not counted$/,
    {
      de: "{1:n} von {2:n} Bildkacheln fehlen; Fahrzeuge dort sind nicht gezählt",
      en: "{1:n} of {2:n} image tiles are missing; vehicles there are not counted",
      fr: "{1:n} tuiles d’image sur {2:n} manquent ; les véhicules à cet endroit ne sont pas comptés",
    },
  ],
  [
    /^(\d+) of (\d+) detection windows failed; vehicles there are not counted$/,
    {
      de: "Die Erkennung ist in {1:n} von {2:n} Bildausschnitten fehlgeschlagen; Fahrzeuge dort sind nicht gezählt",
      en: "The detection failed in {1:n} of {2:n} image sections; vehicles there are not counted",
      fr: "La détection a échoué dans {1:n} sections d’image sur {2:n} ; les véhicules à cet endroit ne sont pas comptés",
    },
  ],
  [
    /^(\d+) detection\(s\) on mapped building roofs removed$/,
    {
      de: "Erkennungen auf Gebäudedächern entfernt: {1:n}",
      en: "Detections on building roofs removed: {1:n}",
      fr: "Détections sur des toits de bâtiments supprimées : {1:n}",
    },
  ],
  [
    /^(\d+) detection\(s\) kept on (\d+) densely packed roof\(s\), read as parking decks$/,
    {
      de: "Als Parkdeck gewertete, dicht belegte Dächer: {2:n}; dort gezählte Fahrzeuge: {1:n}",
      en: "Densely packed roofs read as parking decks: {2:n}; vehicles counted there: {1:n}",
      fr: "Toits très occupés considérés comme parkings : {2:n} ; véhicules comptés à cet endroit : {1:n}",
    },
  ],
  [
    "Official building footprints incomplete (service capped the answer); some roofs may be unmasked",
    {
      de: "Amtliche Gebäudeumrisse unvollständig (der Dienst hat die Antwort begrenzt); auf einzelnen Dächern können Fahrzeuge mitgezählt sein",
      en: "Official building footprints incomplete (the service capped its answer); vehicles on some roofs may be counted",
      fr: "Emprises officielles des bâtiments incomplètes (réponse limitée par le service) ; des véhicules sur certains toits peuvent être comptés",
    },
  ],
  [
    /^Vehicles counted on (.+) \(([^,;()]+)(?:, ([\d.]+) m)?, z(\d+)(, stepped down from z\d+)?; selection: ([\w-]+)\)(?:; own source "(.+?)" has no image at this location \(([^()]+)\))?(?:; tried first: (.+))?$/,
    (g, locale) => {
      const taken = /^\d/.test(g[2] ?? "")
        ? say(
            locale,
            `Aufnahme ${date(g[2], locale)}`,
            `captured ${date(g[2], locale)}`,
            `prise de vue ${date(g[2], locale)}`,
          )
        : say(
            locale,
            "Aufnahmedatum unbekannt",
            "capture date unknown",
            "date de prise de vue inconnue",
          );
      const facts = [
        taken,
        ...(g[3]
          ? [
              say(
                locale,
                `Auflösung ${number(g[3], locale)} m`,
                `resolution ${number(g[3], locale)} m`,
                `résolution ${number(g[3], locale)} m`,
              ),
            ]
          : []),
        word(IMAGE_CHOICE, g[6], locale),
        ...(g[5]
          ? [
              say(
                locale,
                "gröber geladen als gewählt",
                "loaded coarser than chosen",
                "chargée moins finement que prévu",
              ),
            ]
          : []),
      ].join(", ");
      const line = say(
        locale,
        `Fahrzeuge gezählt auf ${g[1]} (${facts})`,
        `Vehicles counted on ${g[1]} (${facts})`,
        `Véhicules comptés sur ${g[1]} (${facts})`,
      );
      const gap = word(OWN_SOURCE_GAP, g[8], locale);
      const own = g[7]
        ? say(
            locale,
            `; die eigene Quelle „${g[7]}“ hat hier kein Bild (${gap})`,
            `; the own source “${g[7]}” has no image here (${gap})`,
            ` ; la source propre « ${g[7]} » n’a pas d’image ici (${gap})`,
          )
        : "";
      const tried = [
        ...(g[9] ?? "").matchAll(/"([^"]+)"( second endpoint)? \(([^()]+)\)/g),
      ]
        .map(([, label, second, why]) => {
          const endpoint = second
            ? say(
                locale,
                ", zweiter Zugang",
                ", second endpoint",
                ", second accès",
              )
            : "";
          return `${label}${endpoint} (${word(OWN_SOURCE_GAP, why, locale)})`;
        })
        .join(", ");
      return (
        line +
        own +
        (tried
          ? say(
              locale,
              `; zuerst versucht: ${tried}`,
              `; tried first: ${tried}`,
              ` ; essayé d’abord : ${tried}`,
            )
          : "")
      );
    },
  ],
  [
    /^Vehicle stock across (\d+) archived images? \((.+?)\): median ([\d.]+), range (\d+)–(\d+)\. The exposure and the point EAL use the current count; the hail EAL detail shows the range\.$/,
    (g, locale) => {
      const span = (g[2] ?? "")
        .split(" to ")
        .map((part) =>
          part === "undated images"
            ? say(
                locale,
                "ohne Aufnahmedatum",
                "undated",
                "sans date de prise de vue",
              )
            : date(part, locale),
        )
        .join(" – ");
      const [n, median, low, high] = [g[1], g[3], g[4], g[5]].map((v) =>
        number(v, locale),
      );
      return say(
        locale,
        `Fahrzeugbestand auf archivierten Bildern (Anzahl ${n}; ${span}): Median ${median}, Spanne ${low}–${high}. Exposure und EAL rechnen mit der aktuellen Zählung.`,
        `Vehicle stock on archived images (number ${n}; ${span}): median ${median}, range ${low}–${high}. The exposure and the EAL use the current count.`,
        `Stock de véhicules sur des images archivées (nombre ${n} ; ${span}) : médiane ${median}, plage ${low}–${high}. L’exposition et l’EAL utilisent le comptage actuel.`,
      );
    },
  ],
];

/** The boundary cascade's account of its choice (`quality.reasons`). */
const BOUNDARY_NOTES: Rule[] = [
  // The stage number is the engine's own; the reader needs only the reason.
  [
    /^stage \d: (.+)$/,
    {
      de: "Grenzermittlung: {1:t}",
      en: "Boundary: {1:t}",
      fr: "Détermination de la limite : {1:t}",
    },
  ],
  [
    /^point check: (.+)$/,
    {
      de: "Prüfung des Punkts: {1:t}",
      en: "Check of the point: {1:t}",
      fr: "Contrôle du point : {1:t}",
    },
  ],
  [
    new RegExp(
      `^${START}(?: \\+ (\\d+) adjacent parcel\\(s\\)(?: \\((\\d+) enclosed\\))?)?, (\\d+) m²(?: with (\\d+) vehicles)?$`,
    ),
    (g, locale) => {
      const n = (v: string | undefined): string => number(v, locale);
      const enclosed = g[3]
        ? say(
            locale,
            `, davon ${n(g[3])} umschlossen`,
            `, ${n(g[3])} of them enclosed`,
            `, dont ${n(g[3])} enclavée(s)`,
          )
        : "";
      const neighbours = g[2]
        ? say(
            locale,
            ` mit Nachbarflurstücken (${n(g[2])}${enclosed})`,
            ` with adjacent parcels (${n(g[2])}${enclosed})`,
            ` avec parcelles voisines (${n(g[2])}${enclosed})`,
          )
        : "";
      const vehicles = g[5]
        ? say(
            locale,
            `, Fahrzeuge darauf: ${n(g[5])}`,
            `, vehicles on it: ${n(g[5])}`,
            `, véhicules dessus : ${n(g[5])}`,
          )
        : "";
      return `${startText(g[1], locale)}${neighbours}, ${n(g[4])} m²${vehicles}`;
    },
  ],
  [
    new RegExp(
      `^${START} is (\\d+) m²(?: with (\\d+) vehicles, too large and too empty for one lot|, too large for one lot)$`,
    ),
    (g, locale) => {
      const start = startText(g[1], locale);
      const area = number(g[2], locale);
      const vehicles = number(g[3], locale);
      return g[3]
        ? say(
            locale,
            `${start}: ${area} m² mit ${vehicles} Fahrzeugen, zu groß und zu leer für ein einzelnes Betriebsgelände`,
            `${start}: ${area} m² with ${vehicles} vehicles, too large and too empty for one lot`,
            `${start} : ${area} m² avec ${vehicles} véhicules, trop grand et trop vide pour un seul site`,
          )
        : say(
            locale,
            `${start}: ${area} m², zu groß für ein einzelnes Betriebsgelände`,
            `${start}: ${area} m², too large for one lot`,
            `${start} : ${area} m², trop grand pour un seul site`,
          );
    },
  ],
  // Boundary engines before cascade v16.
  [
    new RegExp(
      `^${START} \\+ (\\d+) adjacent parcel\\(s\\) hold (\\d+) of (\\d+) lot vehicles$`,
    ),
    (g, locale) => {
      const [parcels, on, all] = [g[2], g[3], g[4]].map((v) =>
        number(v, locale),
      );
      return `${startText(g[1], locale)}${say(
        locale,
        ` mit Nachbarflurstücken (${parcels}); darauf ${on} von ${all} Fahrzeugen des Bestands`,
        ` with adjacent parcels (${parcels}); ${on} of ${all} lot vehicles on them`,
        ` avec parcelles voisines (${parcels}) ; ${on} des ${all} véhicules du parc s’y trouvent`,
      )}`;
    },
  ],
  [
    "parcel at the point is a road, not a plot",
    {
      de: "das Flurstück am Punkt ist eine Straße, kein Betriebsgelände",
      fr: "la parcelle au point est une route, pas un terrain",
    },
  ],
  [
    /^parcel at the point is (\d+) m², outside the plausible range$/,
    {
      de: "das Flurstück am Punkt hat {1:n} m², außerhalb des plausiblen Bereichs",
      fr: "la parcelle au point fait {1:n} m², hors de la plage plausible",
    },
  ],
  [
    "cadastral parcel contains the point",
    {
      de: "der Punkt liegt auf diesem Flurstück",
      fr: "le point se trouve sur cette parcelle",
    },
  ],
  // Current engine, one note each.
  [
    "the geocoder knew only the street or the town, not the house number; check that the outline is the dealership",
    {
      de: "Die Adresssuche kannte nur die Straße oder den Ort, nicht die Hausnummer; prüfen, ob die Fläche zum Autohaus gehört",
      fr: "La recherche d’adresse ne connaissait que la rue ou la localité, pas le numéro ; vérifier que la surface est celle de la concession",
    },
  ],
  [
    "most of the outline carries other house numbers than the dealership",
    {
      de: "Der größte Teil der Fläche trägt andere Hausnummern als das Autohaus",
      fr: "La plus grande partie de la surface porte d’autres numéros que la concession",
    },
  ],
  [
    "the dealership's address is on a parcel outside the outline",
    {
      de: "Die Adresse des Autohauses liegt auf einem Flurstück außerhalb der Fläche",
      fr: "L’adresse de la concession se trouve sur une parcelle hors de la surface",
    },
  ],
  [
    "no building stands inside the outline",
    {
      de: "Auf der Fläche steht kein Gebäude",
      fr: "Aucun bâtiment ne se trouve sur la surface",
    },
  ],
  [
    "the cadastre answered without the parcel at the point",
    {
      de: "Das Kataster hat ohne das Flurstück am Punkt geantwortet",
      fr: "Le cadastre a répondu sans la parcelle au point",
    },
  ],
  [
    "building footprints or cadastral addresses and land use did not answer; the outline was decided without them",
    {
      de: "Gebäudeumrisse oder Adressen und Nutzungsarten des Katasters waren nicht abrufbar; die Fläche wurde ohne sie bestimmt",
      fr: "Les emprises de bâtiments ou les adresses et l’utilisation du sol du cadastre n’ont pas répondu ; la surface a été déterminée sans elles",
    },
  ],
  [
    /^(\d+) of (\d+) vehicles inside the outline stand on a building footprint and are not counted$/,
    {
      de: "{1:n} von {2:n} Fahrzeugen auf der Fläche stehen auf einem Gebäudeumriss und werden nicht gezählt",
      fr: "{1:n} véhicules sur {2:n} dans la surface se trouvent sur l’emprise d’un bâtiment et ne sont pas comptés",
    },
  ],
  [
    /^the dealership's address is on a parcel (\d+) m from the point; the boundary starts there$/,
    {
      de: "Die Adresse des Autohauses liegt auf einem Flurstück {1:n} m vom Punkt entfernt; die Grenze beginnt dort",
      fr: "L’adresse de la concession se trouve sur une parcelle à {1:n} m du point ; la limite part de là",
    },
  ],
  [
    /^the parcel at the point carries another house number; the dealership's address is on a parcel (\d+) m away with a vehicle lot of its own, and the boundary starts there$/,
    {
      de: "Das Flurstück am Punkt hat eine andere Hausnummer; die Adresse des Autohauses liegt auf einem {1:n} m entfernten Flurstück mit eigenem Fahrzeugbestand, die Grenze beginnt dort",
      fr: "La parcelle au point porte un autre numéro ; l’adresse de la concession se trouve sur une parcelle à {1:n} m avec son propre parc de véhicules, la limite part de là",
    },
  ],
  [
    "no vehicle lot on the parcels at the point",
    {
      de: "kein Fahrzeugbestand auf den Flurstücken am Punkt",
      fr: "aucun parc de véhicules sur les parcelles au point",
    },
  ],
  [
    "no cadastral parcels here",
    {
      de: "hier sind keine Flurstücke verfügbar",
      fr: "aucune parcelle cadastrale disponible ici",
    },
  ],
  [
    "no cadastral parcel contains the point",
    {
      de: "der Punkt liegt auf keinem Flurstück",
      fr: "aucune parcelle cadastrale ne contient le point",
    },
  ],
  [
    "the point lies on a road parcel",
    {
      de: "der Punkt liegt auf einem Straßenflurstück",
      fr: "le point se trouve sur une parcelle de voirie",
    },
  ],
  [
    /^the point lies on a road parcel and no plot within (\d+) m holds vehicles$/,
    {
      de: "der Punkt liegt auf einem Straßenflurstück, und im Umkreis von {1:n} m steht auf keinem Flurstück ein Fahrzeugbestand",
      fr: "le point se trouve sur une parcelle de voirie et aucun terrain à moins de {1:n} m ne porte de véhicules",
    },
  ],
  [
    "parcel at the point is a field strip; the cadastre does not outline the site here",
    {
      de: "das Flurstück am Punkt ist ein Feldstreifen; das Kataster bildet das Gelände hier nicht ab",
      fr: "la parcelle au point est une bande de champ ; le cadastre ne délimite pas le site ici",
    },
  ],
  [
    "parcel union failed",
    {
      de: "die Flurstücke ließen sich nicht zusammenfassen",
      en: "the parcels could not be joined",
      fr: "les parcelles n’ont pas pu être réunies",
    },
  ],
  [
    /^(\d+) archived images: (\d+) parcel\(s\) no image shows in use left out, (\d+) parcel\(s\) in use with the site joined$/,
    {
      de: "Archivbilder ausgewertet: {1:n}; ungenutzte Flurstücke weggelassen: {2:n}; mitgenutzte Flurstücke aufgenommen: {3:n}",
      en: "archived images evaluated: {1:n}; unused parcels left out: {2:n}; parcels used with the site joined: {3:n}",
      fr: "images archivées évaluées : {1:n} ; parcelles inutilisées écartées : {2:n} ; parcelles utilisées avec le site ajoutées : {3:n}",
    },
  ],
  [
    /^(\d+) parcel\(s\) of a further address confirmed in the editor joined$/,
    {
      de: "Flurstücke einer weiteren, im Editor bestätigten Adresse aufgenommen: {1:n}",
      en: "parcels of a further address confirmed in the editor joined: {1:n}",
      fr: "parcelles d’une autre adresse confirmée dans l’éditeur ajoutées : {1:n}",
    },
  ],
  [
    /^(\d+) building\(s\) across the parcel line kept whole$/,
    {
      de: "Gebäude über der Flurstücksgrenze ganz einbezogen: {1:n}",
      en: "buildings across the parcel line kept whole: {1:n}",
      fr: "bâtiments à cheval sur la limite de parcelle inclus en entier : {1:n}",
    },
  ],
  [
    /^in doubt: (\d+) m² (joined|left out) at (\d+)%(?: \((.+)\))?$/,
    (g, locale) => {
      const joined = g[2] === "joined";
      const why = g[4] ? `; ${featureList(g[4], locale)}` : "";
      const area = number(g[1], locale);
      return say(
        locale,
        `fraglich: ${area} m² ${joined ? "aufgenommen" : "weggelassen"} (Zugehörigkeit ${g[3]} %${why})`,
        `in doubt: ${area} m² ${joined ? "joined" : "left out"} (belongs to the site: ${g[3]}%${why})`,
        `douteux : ${area} m² ${joined ? "ajoutés" : "écartés"} (appartenance ${g[3]} %${why})`,
      );
    },
  ],
  [
    /^growth stopped at the area limit of (\d+) m²$/,
    {
      de: "bei der Flächengrenze von {1:n} m² beendet",
      en: "stopped at the area limit of {1:n} m²",
      fr: "arrêté à la limite de surface de {1:n} m²",
    },
  ],
  [
    "the site reaches beyond the image the vehicles were counted on",
    {
      de: "das Gelände reicht über das ausgewertete Luftbild hinaus",
      fr: "le site dépasse l’image sur laquelle les véhicules ont été comptés",
    },
  ],
  [
    "no vehicle detection",
    { de: "keine Fahrzeugerkennung", fr: "pas de détection de véhicules" },
  ],
  [
    "no vehicle lot at the point",
    {
      de: "kein Fahrzeugbestand am Punkt",
      fr: "aucun parc de véhicules au point",
    },
  ],
  [
    /^only (\d+) vehicles at the point, too few to outline a lot$/,
    {
      de: "zu wenige Fahrzeuge am Punkt für einen Umriss ({1:n})",
      fr: "trop peu de véhicules au point pour tracer un contour ({1:n})",
    },
  ],
  [
    /^vehicle lot outline is (\d+) m², outside the plausible range$/,
    {
      de: "der Umriss der Fahrzeuge hat {1:n} m², außerhalb des plausiblen Bereichs",
      fr: "le contour des véhicules fait {1:n} m², hors de la plage plausible",
    },
  ],
  [
    /^outline of (\d+) vehicles, but only (\d+) of them stand off the street$/,
    {
      de: "Umriss aus {1:n} Fahrzeugen, aber nur {2:n} davon stehen abseits der Straße",
      fr: "contour de {1:n} véhicules, dont seulement {2:n} hors de la rue",
    },
  ],
  [
    /^a parcel with the dealership's house number (\d+) m away holds a larger vehicle lot \((\d+)\); check which one is the dealership$/,
    {
      de: "Ein Flurstück mit der Hausnummer des Autohauses liegt {1:n} m entfernt und trägt mehr Fahrzeuge ({2:n}); prüfen, welches das Autohaus ist",
      fr: "Une parcelle portant le numéro de la concession, à {1:n} m, compte plus de véhicules ({2:n}) ; vérifier laquelle est la concession",
    },
  ],
  [
    /^outline of (\d+) lot vehicles$/,
    {
      de: "Umriss des Fahrzeugbestands ({1:n} Fahrzeuge)",
      fr: "contour du parc de véhicules ({1:n} véhicules)",
    },
  ],
  [
    "OSM not cached",
    {
      de: "OpenStreetMap-Daten lagen nicht vor",
      en: "OpenStreetMap data was not at hand",
      fr: "les données OpenStreetMap n’étaient pas disponibles",
    },
  ],
  [
    "no OSM dealer area at the point",
    {
      de: "keine Händlerfläche in OpenStreetMap am Punkt",
      en: "no dealer area in OpenStreetMap at the point",
      fr: "aucune zone de concession dans OpenStreetMap au point",
    },
  ],
  [
    "OSM dealer area contains the point",
    {
      de: "der Punkt liegt in einer Händlerfläche aus OpenStreetMap",
      en: "a dealer area from OpenStreetMap contains the point",
      fr: "le point se trouve dans une zone de concession d’OpenStreetMap",
    },
  ],
  [
    /^OSM dealer area contains the point but is named "(.+)"$/,
    {
      de: "der Punkt liegt in einer Händlerfläche aus OpenStreetMap, die aber „{1}“ heißt",
      en: "a dealer area from OpenStreetMap contains the point but is named “{1}”",
      fr: "le point se trouve dans une zone de concession d’OpenStreetMap, mais nommée « {1} »",
    },
  ],
  [
    "OSM dealer area matches name/address and contains the point",
    {
      de: "eine Händlerfläche aus OpenStreetMap passt zu Name oder Adresse und enthält den Punkt",
      en: "a dealer area from OpenStreetMap matches name or address and contains the point",
      fr: "une zone de concession d’OpenStreetMap correspond au nom ou à l’adresse et contient le point",
    },
  ],
  [
    /^OSM dealer area matches name\/address, (\d+) m from the point$/,
    {
      de: "eine Händlerfläche aus OpenStreetMap passt zu Name oder Adresse, {1:n} m vom Punkt entfernt",
      en: "a dealer area from OpenStreetMap matches name or address, {1:n} m from the point",
      fr: "une zone de concession d’OpenStreetMap correspond au nom ou à l’adresse, à {1:n} m du point",
    },
  ],
  [
    /^(\d+) m marker at the point \(off the site\)$/,
    {
      de: "Markierung mit {1:n} m Radius am Punkt (nicht auf einem Betriebsgelände)",
      en: "marker of {1:n} m at the point (not on a lot)",
      fr: "marque de {1:n} m au point (hors d’un site)",
    },
  ],
  [
    "synthetic circle around the point",
    {
      de: "geschätzter Kreis um den Punkt",
      en: "estimated circle around the point",
      fr: "cercle estimé autour du point",
    },
  ],
  [
    "cadastre answer capped; the parcel at the point is missing",
    {
      de: "Die Antwort des Katasterdienstes war begrenzt; das Flurstück am Punkt fehlt",
      en: "The cadastre service capped its answer; the parcel at the point is missing",
      fr: "La réponse du service cadastral était limitée ; la parcelle au point manque",
    },
  ],
  [
    "cadastre answer capped near the point",
    {
      de: "Die Antwort des Katasterdienstes war nahe am Punkt begrenzt",
      en: "The cadastre service capped its answer near the point",
      fr: "La réponse du service cadastral était limitée près du point",
    },
  ],
  [
    /^cadastre complete within (\d+) m of the point only$/,
    {
      de: "Das Kataster ist nur im Umkreis von {1:n} m um den Punkt vollständig",
      en: "The cadastre is complete only within {1:n} m of the point",
      fr: "Le cadastre n’est complet que dans un rayon de {1:n} m autour du point",
    },
  ],
  [
    "cadastre service unreachable — re-analyse when online",
    {
      de: "Katasterdienst nicht erreichbar; später neu analysieren",
      en: "Cadastre service unreachable; analyze again later",
      fr: "Service cadastral injoignable ; relancer l’analyse plus tard",
    },
  ],
  [
    "OpenStreetMap had not answered — re-analysing may change the boundary",
    {
      de: "OpenStreetMap hatte noch nicht geantwortet; eine neue Analyse kann eine andere Grenze ergeben",
      en: "OpenStreetMap had not answered yet; a new analysis may give a different boundary",
      fr: "OpenStreetMap n’avait pas encore répondu ; une nouvelle analyse peut donner une autre limite",
    },
  ],
  [
    "aerial image did not load — re-analyse later",
    {
      de: "Das Luftbild ließ sich nicht laden, deshalb keine Fahrzeugerkennung; später neu analysieren",
      en: "The aerial image did not load, so no vehicles were detected; analyze again later",
      fr: "L’image aérienne n’a pas pu être chargée, donc pas de détection de véhicules ; relancer l’analyse plus tard",
    },
  ],
  [
    "no vehicle detection — re-analyse with a model",
    {
      de: "Keine Fahrzeugerkennung; mit installiertem Erkennungsmodell neu analysieren",
      en: "No vehicle detection; analyze again with a detection model installed",
      fr: "Pas de détection de véhicules ; relancer l’analyse avec un modèle de détection installé",
    },
  ],
  [
    "land-use sections unavailable — parcels kept whole, open land not cut off",
    {
      de: "Nutzungsflächen nicht verfügbar; Flurstücke bleiben ganz, Freiflächen sind nicht abgetrennt",
      en: "Land-use sections unavailable; parcels kept whole, open land not cut off",
      fr: "Surfaces d’usage indisponibles ; parcelles entières, terrains ouverts non retranchés",
    },
  ],
  [
    /^the point lies in vegetation \((\d+) % within (\d+) m\) with no building or vehicles near it$/,
    {
      de: "der Punkt liegt im Grünen ({1} % im Umkreis von {2:n} m), ohne Gebäude oder Fahrzeuge in der Nähe",
      fr: "le point se trouve dans la végétation ({1} % dans un rayon de {2:n} m), sans bâtiment ni véhicule à proximité",
    },
  ],
  [
    /^the cadastre lists the parcel at the point as open land \((\d+) %\) and no building or vehicles are near it$/,
    {
      de: "das Kataster führt das Flurstück am Punkt als Freifläche ({1} %), ohne Gebäude oder Fahrzeuge in der Nähe",
      fr: "le cadastre classe la parcelle au point comme terrain ouvert ({1} %), sans bâtiment ni véhicule à proximité",
    },
  ],
  [
    "a building is near the point",
    {
      de: "ein Gebäude steht nahe am Punkt",
      fr: "un bâtiment est proche du point",
    },
  ],
  [
    "vehicles stand near the point",
    {
      de: "Fahrzeuge stehen nahe am Punkt",
      fr: "des véhicules se trouvent près du point",
    },
  ],
  [
    "the ground at the point is not open land",
    {
      de: "der Punkt liegt nicht auf einer Freifläche",
      fr: "le terrain au point n’est pas un terrain ouvert",
    },
  ],
  [
    /^nearest vehicle lot (\d+) m away used instead; check that it is the dealership$/,
    {
      de: "stattdessen der nächste Fahrzeugbestand in {1:n} m Entfernung verwendet; prüfen, ob es das Autohaus ist",
      fr: "parc de véhicules le plus proche, à {1:n} m, utilisé à la place ; vérifier qu’il s’agit de la concession",
    },
  ],
  [
    /^no vehicle lot within (\d+) m; correct the position$/,
    {
      de: "kein Fahrzeugbestand im Umkreis von {1:n} m; Position korrigieren",
      fr: "aucun parc de véhicules à moins de {1:n} m ; corriger la position",
    },
  ],
  [
    /^imagery taken in winter \((.+)\); vehicles in shadow may be missing$/,
    {
      de: "Luftbild aus dem Winter ({1:d}); Fahrzeuge im Schatten können fehlen",
      en: "Image taken in winter ({1:d}); vehicles in shadow may be missing",
      fr: "Image prise en hiver ({1:d}) ; des véhicules à l’ombre peuvent manquer",
    },
  ],
  [
    /^imagery is (\d+) years old \((.+)\); the site may have changed$/,
    {
      de: "Das Luftbild ist {1:n} Jahre alt ({2:d}); der Standort kann sich verändert haben",
      en: "The image is {1:n} years old ({2:d}); the site may have changed",
      fr: "L’image a {1:n} ans ({2:d}) ; le site a pu changer",
    },
  ],
  [
    /^geocoding ambiguous: '(.+)' matched about as well, (\d+) m away$/,
    {
      de: "Adresse nicht eindeutig: „{1}“ passt etwa gleich gut, {2:n} m entfernt",
      en: "Address ambiguous: “{1}” matched about as well, {2:n} m away",
      fr: "Adresse ambiguë : « {1} » correspond à peu près aussi bien, à {2:n} m",
    },
  ],
];

const RULES: Rule[] = [
  ...SOURCES,
  ...METHODS,
  ...LIMITATIONS,
  ...BOUNDARY_NOTES,
];
const EXACT = new Map<string, Texts | Render>();
const PATTERNS: Array<[RegExp, Texts | Render]> = [];
for (const [pattern, texts] of RULES)
  if (typeof pattern === "string") EXACT.set(pattern, texts);
  else PATTERNS.push([pattern, texts]);

function matchRule(text: string): { texts: Texts | Render; g: Groups } | null {
  const exact = EXACT.get(text);
  if (exact) return { texts: exact, g: [text] };
  for (const [pattern, texts] of PATTERNS) {
    const g = pattern.exec(text);
    if (g) return { texts, g };
  }
  return null;
}

/** The boundary cascade joins the notes of one stage with this. */
const JOINT = "; ";

/**
 * A stored source, method, limitation or boundary note in `locale`. Text
 * without a rule comes back as stored; of a joined line, the known parts
 * are translated and the others stay.
 */
export function provenanceText(text: string, locale: ProvenanceLocale): string {
  const match = matchRule(text);
  if (match) {
    const { texts, g } = match;
    if (typeof texts === "function") return texts(g, locale);
    const template = texts[locale];
    return template == null ? text : fill(template, g, locale);
  }
  if (!text.includes(JOINT)) return text;
  return text
    .split(JOINT)
    .map((part) => (matchRule(part) ? provenanceText(part, locale) : part))
    .join(locale === "fr" ? " ; " : JOINT);
}

/**
 * Whether every part of a stored line has a rule, nested parts included
 * (for the guard test).
 */
export function hasProvenanceText(text: string): boolean {
  const nested =
    /^(?:stage \d|point check): (.+)$/.exec(text) ??
    /^(.*), roof mask \(.+\)$/.exec(text) ??
    /^(.*); anchor: .+$/.exec(text);
  if (nested) return hasProvenanceText(nested[1]);
  return (
    matchRule(text) != null ||
    (text.includes(JOINT) &&
      text.split(JOINT).every((part) => matchRule(part) != null))
  );
}

// --- Lines around the stored text -------------------------------------------

/** The limitation `riskLimitations` writes for weak source agreement. */
export const BOUNDARY_DISAGREEMENT =
  "Boundary sources do not sufficiently agree";

/**
 * The stored risk limitations of a site that hold. Earlier versions wrote
 * that the boundary sources disagree also where there was only one source.
 */
export function siteLimitations(
  d: Pick<AnalyzedDealership, "boundary" | "risk">,
): string[] {
  return (d.risk?.limitations ?? []).filter(
    (line) =>
      line !== BOUNDARY_DISAGREEMENT || boundarySourcesCompared(d.boundary),
  );
}

/**
 * A risk limitation of a site. Written at analysis time: a boundary
 * confirmed by hand later would otherwise read as a contradiction.
 */
export function limitationText(
  d: Pick<AnalyzedDealership, "boundary">,
  limitation: string,
  locale: ProvenanceLocale,
): string {
  const text = provenanceText(limitation, locale);
  const confirmed =
    d.boundary?.source === "manual" || d.boundary?.confirmedAt != null;
  return limitation === BOUNDARY_DISAGREEMENT && confirmed
    ? text +
        say(
          locale,
          " – die Grenze wurde danach von Hand bestätigt",
          " – the boundary was then confirmed by hand",
          " – la limite a ensuite été confirmée à la main",
        )
    : text;
}

/** "Source: method", with a mark when a fallback was used. */
export function evidenceText(
  evidence: Pick<RiskEvidence, "source" | "method" | "fallbackUsed">,
  locale: ProvenanceLocale,
): string {
  const line = `${provenanceText(evidence.source, locale)}${locale === "fr" ? " : " : ": "}${provenanceText(evidence.method, locale)}`;
  return evidence.fallbackUsed
    ? line +
        say(
          locale,
          " · Ersatzverfahren",
          " · fallback method",
          " · méthode de repli",
        )
    : line;
}
