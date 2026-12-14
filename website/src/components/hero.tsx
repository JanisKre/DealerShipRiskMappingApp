import { ArrowRight, BookOpen, Download } from "lucide-react";
import { Screenshot } from "@/components/screenshot";
import { Button } from "@/components/ui/button";
import { type Localized, useLang } from "@/lib/i18n";
import { DOWNLOADS, detectPlatform, sitePath } from "@/lib/site";

const T: Localized<{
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
    title: "Hail risk for every dealership lot, on your own machine.",
    intro:
      "A desktop app that screens car dealership portfolios for hail exposure. It finds each lot on aerial imagery, counts the vehicles on it and shows how the expected loss is calculated. Everything runs locally, without accounts or telemetry.",
    download: "Download",
    downloadFor: (os) => `Download for ${os}`,
    docs: "Read the docs",
    facts: "Open source under AGPL-3.0 · macOS and Windows · still in development",
    otherPlatforms: "Other platforms and install notes",
    shotAlt:
      "App window: a list of dealerships with hail zone and expected annual loss, next to an aerial image with a lot outlined and a dot on every counted vehicle.",
    caption:
      "The app with the public sample portfolio: one lot outlined from cadastral parcels, 65 vehicles counted on it. The hail figures are screening estimates with placeholder values, not a pricing or underwriting decision. Aerial image: © GeoBasis-DE / NRW (2026), dl-de/zero-2-0.",
  },
  de: {
    title: "Hagelrisiko für jedes Autohaus-Gelände, auf deinem eigenen Rechner.",
    intro:
      "Eine Desktop-App, die Autohaus-Portfolios auf ihr Hagelrisiko prüft. Sie findet jedes Gelände im Luftbild, zählt die Fahrzeuge darauf und zeigt, wie der erwartete Schaden berechnet wird. Alles läuft lokal, ohne Konto und ohne Telemetrie.",
    download: "Download",
    downloadFor: (os) => `Download für ${os}`,
    docs: "Zur Doku",
    facts: "Open Source unter AGPL-3.0 · macOS und Windows · noch in Entwicklung",
    otherPlatforms: "Andere Plattformen und Installationshinweise",
    shotAlt:
      "App-Fenster: eine Liste von Autohäusern mit Hagelzone und erwartetem Jahresschaden, daneben ein Luftbild mit umrissenem Gelände und einem Punkt auf jedem gezählten Fahrzeug.",
    caption:
      "Die App mit dem öffentlichen Beispiel-Portfolio: ein Gelände, aus Flurstücken umrissen, mit 65 gezählten Fahrzeugen. Die Hagelwerte sind Screening-Schätzungen mit Platzhalterwerten, keine Tarif- oder Zeichnungsentscheidung. Luftbild: © GeoBasis-DE / NRW (2026), dl-de/zero-2-0.",
  },
  fr: {
    title: "Le risque de grêle de chaque concession, sur votre propre machine.",
    intro:
      "Une application de bureau qui évalue l’exposition à la grêle des portefeuilles de concessions automobiles. Elle repère chaque site sur l’image aérienne, compte les véhicules qui s’y trouvent et montre comment la perte attendue est calculée. Tout fonctionne en local, sans compte ni télémétrie.",
    download: "Télécharger",
    downloadFor: (os) => `Télécharger pour ${os}`,
    docs: "Lire la documentation",
    facts: "Open source sous AGPL-3.0 · macOS et Windows · encore en développement",
    otherPlatforms: "Autres plateformes et notes d’installation",
    shotAlt:
      "Fenêtre de l’application : une liste de concessions avec zone de grêle et perte annuelle attendue, à côté d’une image aérienne avec le site délimité et un point sur chaque véhicule compté.",
    caption:
      "L’application avec le portefeuille d’exemple public : un site délimité à partir des parcelles cadastrales, 65 véhicules comptés. Les valeurs de grêle sont des estimations de screening avec des valeurs provisoires, pas une décision de tarification ou de souscription. Image aérienne : © GeoBasis-DE / NRW (2026), dl-de/zero-2-0.",
  },
};

export function Hero(): React.JSX.Element {
  const t = T[useLang()];
  const platform = detectPlatform(navigator.userAgent);
  const primary = DOWNLOADS.find((d) => d.platform === platform);

  return (
    <section id="top" className="border-b">
      <div className="mx-auto flex max-w-6xl flex-col gap-10 px-4 pt-14 pb-12 sm:px-6 md:gap-14 md:pt-20 md:pb-16">
        <div className="flex max-w-3xl flex-col items-start gap-6">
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

        <figure className="flex flex-col gap-3">
          {/* On phones the window is cropped to the map, where the lot is. */}
          <Screenshot
            shot="map"
            alt={t.shotAlt}
            priority
            className="shadow-sm"
            imgClassName="max-sm:aspect-[4/3] max-sm:object-cover max-sm:object-[68%_50%]"
          />
          <figcaption className="text-muted-foreground max-w-3xl text-sm text-pretty">
            {t.caption}
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
