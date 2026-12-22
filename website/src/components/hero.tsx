import {
  ArrowRight,
  BookOpen,
  Car,
  CloudHail,
  Download,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  MapPinned,
} from "lucide-react";
import { LiveDemo } from "@/components/live-demo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type Localized, useLang } from "@/lib/i18n";
import { DOWNLOADS, detectPlatform, MODEL_URL, sitePath } from "@/lib/site";

/**
 * The six steps of one portfolio run, shown as a window next to the headline.
 * Each step leads to where the page or the user guide shows it.
 */
const PIPELINE = [
  { icon: FileSpreadsheet, key: "import", href: sitePath("home", "import-format") },
  { icon: MapPinned, key: "boundaries", href: "#step-boundary" },
  { icon: Car, key: "vehicles", href: "#step-vehicles" },
  { icon: CloudHail, key: "hail", href: "#step-hail" },
  { icon: LayoutDashboard, key: "dashboard", href: "#app" },
  { icon: FileText, key: "memo", href: sitePath("home", "reports") },
] as const;

type Step = (typeof PIPELINE)[number]["key"];

const T: Localized<{
  window: string;
  steps: Record<Step, string>;
  isNew: string;
  model: string;
  title: string;
  intro: string;
  download: string;
  downloadFor: (os: string) => string;
  docs: string;
  facts: string;
  otherPlatforms: string;
  shotAlt: string;
  caption: string;
}> = {
  en: {
    isNew: "New",
    model: "Detection model on Hugging Face",
    title: "Hail risk for every dealership lot, on your own machine.",
    intro:
      "A desktop app that screens car dealership portfolios for hail exposure. It finds each lot on aerial imagery, counts the vehicles on it and shows how the expected loss is calculated. Everything runs locally, without accounts or telemetry.",
    download: "Download",
    downloadFor: (os) => `Download for ${os}`,
    docs: "Read the docs",
    facts: "Open source under AGPL-3.0 · macOS and Windows · still in development",
    otherPlatforms: "Other platforms and install notes",
    window: "One portfolio, six steps",
    steps: {
      import: "Import portfolio",
      boundaries: "Detect lot boundaries",
      vehicles: "Count vehicles",
      hail: "Score hail & EAL",
      dashboard: "Map & dashboard",
      memo: "Memo & export",
    },
    shotAlt:
      "App window: a list of dealerships with hail zone and expected annual loss, next to an aerial image with a lot outlined and a dot on every counted vehicle.",
    caption:
      "The hail figures are screening estimates with uncalibrated values, not a pricing or underwriting decision. Aerial images and parcels: German state surveying offices under open licences (named on the map); basemap © GeoBasis-DE / BKG, CC BY 4.0; sample dealerships © OpenStreetMap contributors, ODbL.",
  },
  de: {
    isNew: "Neu",
    model: "Erkennungsmodell auf Hugging Face",
    title: "Hagelrisiko für jedes Autohaus-Gelände, auf deinem eigenen Rechner.",
    intro:
      "Eine Desktop-App, die Autohaus-Portfolios auf ihr Hagelrisiko prüft. Sie findet jedes Gelände im Luftbild, zählt die Fahrzeuge darauf und zeigt, wie der erwartete Schaden berechnet wird. Alles läuft lokal, ohne Konto und ohne Telemetrie.",
    download: "Download",
    downloadFor: (os) => `Download für ${os}`,
    docs: "Zur Doku",
    facts: "Open Source unter AGPL-3.0 · macOS und Windows · noch in Entwicklung",
    otherPlatforms: "Andere Plattformen und Installationshinweise",
    window: "Ein Portfolio, sechs Schritte",
    steps: {
      import: "Portfolio importieren",
      boundaries: "Grundstücksgrenzen erkennen",
      vehicles: "Fahrzeuge zählen",
      hail: "Hagel & EAL bewerten",
      dashboard: "Karte & Dashboard",
      memo: "Memo & Export",
    },
    shotAlt:
      "App-Fenster: eine Liste von Autohäusern mit Hagelzone und erwartetem Jahresschaden, daneben ein Luftbild mit umrissenem Gelände und einem Punkt auf jedem gezählten Fahrzeug.",
    caption:
      "Die Hagelwerte sind Screening-Schätzungen mit nicht kalibrierten Werten, keine Tarif- oder Zeichnungsentscheidung. Luftbilder und Flurstücke: Vermessungsverwaltungen der Länder unter offenen Lizenzen (in der Karte genannt); Grundkarte © GeoBasis-DE / BKG, CC BY 4.0; Beispiel-Autohäuser © OpenStreetMap-Mitwirkende, ODbL.",
  },
  fr: {
    isNew: "Nouveau",
    model: "Modèle de détection sur Hugging Face",
    title: "Le risque de grêle de chaque concession, sur votre propre machine.",
    intro:
      "Une application de bureau qui évalue l’exposition à la grêle des portefeuilles de concessions automobiles. Elle repère chaque site sur l’image aérienne, compte les véhicules qui s’y trouvent et montre comment la perte attendue est calculée. Tout fonctionne en local, sans compte ni télémétrie.",
    download: "Télécharger",
    downloadFor: (os) => `Télécharger pour ${os}`,
    docs: "Lire la documentation",
    facts: "Open source sous AGPL-3.0 · macOS et Windows · encore en développement",
    otherPlatforms: "Autres plateformes et notes d’installation",
    window: "Un portefeuille, six étapes",
    steps: {
      import: "Importer le portefeuille",
      boundaries: "Détecter les limites de parcelle",
      vehicles: "Compter les véhicules",
      hail: "Évaluer la grêle & l’EAL",
      dashboard: "Carte & tableau de bord",
      memo: "Note & export",
    },
    shotAlt:
      "Fenêtre de l’application : une liste de concessions avec zone de grêle et perte annuelle attendue, à côté d’une image aérienne avec le site délimité et un point sur chaque véhicule compté.",
    caption:
      "Les valeurs de grêle sont des estimations de screening avec des valeurs non calibrées, pas une décision de tarification ou de souscription. Images aériennes et parcelles : administrations cadastrales des Länder sous licences ouvertes (indiquées sur la carte) ; fond de carte © GeoBasis-DE / BKG, CC BY 4.0 ; concessions d’exemple © contributeurs OpenStreetMap, ODbL.",
  },
};

export function Hero(): React.JSX.Element {
  const t = T[useLang()];
  const platform = detectPlatform(navigator.userAgent);
  const primary = DOWNLOADS.find((d) => d.platform === platform);

  return (
    <section id="top" className="border-b">
      <div className="mx-auto flex max-w-6xl flex-col gap-10 px-4 pt-14 pb-12 sm:px-6 md:gap-14 md:pt-20 md:pb-16">
        <div className="grid items-center gap-10 lg:grid-cols-[1.25fr_1fr] lg:gap-12">
          <div className="flex flex-col items-start gap-6">
            <a
              href={MODEL_URL}
              className="group hover:bg-accent/60 focus-visible:ring-ring -mb-2 inline-flex items-center gap-2 rounded-lg border p-1 pr-2.5 text-sm outline-none focus-visible:ring-2"
            >
              <Badge>{t.isNew}</Badge>
              <span>{t.model}</span>
              <ArrowRight className="text-muted-foreground size-3.5 shrink-0" />
            </a>

            <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
              {t.title}
            </h1>

            <p className="text-muted-foreground text-lg text-pretty">{t.intro}</p>

            <div className="flex flex-wrap gap-3">
              <Button size="lg" asChild>
                <a href={primary ? primary.href : "#download"}>
                  <Download />
                  {primary
                    ? t.downloadFor(
                        primary.os === "macOS" ? `${primary.os} (${primary.label})` : primary.os,
                      )
                    : t.download}
                </a>
              </Button>
              <Button size="lg" variant="outline" asChild>
                <a href={sitePath("home", "docs")}>
                  <BookOpen />
                  {t.docs}
                </a>
              </Button>
            </div>

            <div className="text-muted-foreground flex flex-col gap-1 text-sm">
              <p>{t.facts}</p>
              {primary && (
                <a
                  href="#download"
                  className="hover:text-foreground inline-flex items-center gap-1 self-start"
                >
                  {t.otherPlatforms} <ArrowRight className="size-3.5" />
                </a>
              )}
            </div>
          </div>

          <PipelineWindow title={t.window} steps={t.steps} />
        </div>

        <figure id="app" className="flex scroll-mt-20 flex-col gap-3">
          <LiveDemo scene="map" alt={t.shotAlt} note />
          <figcaption className="text-muted-foreground max-w-3xl text-sm text-pretty">
            {t.caption}
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

function PipelineWindow({
  title,
  steps,
}: {
  title: string;
  steps: Record<Step, string>;
}): React.JSX.Element {
  return (
    <div className="bg-card rounded-xl border shadow-xl">
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <span className="size-3 rounded-full bg-[#ff5f57]" />
        <span className="size-3 rounded-full bg-[#febc2e]" />
        <span className="size-3 rounded-full bg-[#28c840]" />
        <span className="text-muted-foreground ml-2 text-xs">{title}</span>
      </div>
      <ol className="p-2 sm:p-3">
        {PIPELINE.map((step, i) => (
          <li key={step.key} className="relative">
            {i < PIPELINE.length - 1 && (
              <span
                aria-hidden
                className="bg-border absolute top-11 -bottom-2 left-[25px] w-px"
              />
            )}
            <a
              href={step.href}
              className="group hover:bg-accent/60 focus-visible:ring-ring relative flex items-center gap-4 rounded-lg p-2 text-sm font-medium outline-none focus-visible:ring-2"
            >
              <span className="bg-accent text-accent-foreground group-hover:bg-primary group-hover:text-primary-foreground flex size-9 shrink-0 items-center justify-center rounded-lg transition-colors">
                <step.icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1">{steps[step.key]}</span>
              <ArrowRight className="text-muted-foreground size-4 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}
