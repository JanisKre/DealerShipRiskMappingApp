import { ArrowUpRight } from "lucide-react";
import { LiveDemo, type Scene } from "@/components/live-demo";
import { Section } from "@/components/section";
import { Button } from "@/components/ui/button";
import { type Localized, useLang } from "@/lib/i18n";
import { MODEL_URL } from "@/lib/site";

/**
 * The three steps the app does for every location, each with a click demo
 * of just that part of the app (components/live-demo.tsx). The hero's step
 * list links to the `step-…` ids.
 */
const STEPS = [
  { key: "boundary", scene: "boundary" },
  { key: "vehicles", scene: "vehicles" },
  { key: "hail", scene: "hail" },
] as const satisfies readonly { key: string; scene: Scene }[];

const MORE = ["dashboard", "memo", "local"] as const;

type Step = (typeof STEPS)[number]["key"];
type More = (typeof MORE)[number];

const T: Localized<{
  title: string;
  steps: Record<Step, { title: string; text: string; alt: string }>;
  model: { result: string; open: string };
  more: Record<More, { title: string; text: string }>;
}> = {
  en: {
    title: "From address list to underwriting memo",
    steps: {
      boundary: {
        title: "Find the lot",
        text: "Cadastral parcels are joined into one lot, guided by where the vehicles stand. Every outline comes with a confidence score and reasons to review. You confirm it or redraw it on the map.",
        alt: "Aerial image with the lot outlined and a dot on each counted vehicle. Below it: parcels of the site, 4,110 m², 75% confidence.",
      },
      vehicles: {
        title: "Count the vehicles",
        text: "A detection model trained on dealership lots counts the vehicles on the aerial image, on your computer. Each count names the image source, its date and its resolution, and you can correct it by hand.",
        alt: "Close-up of the aerial image: a dot on every vehicle inside the lot boundary, none on the cars parked next door.",
      },
      hail: {
        title: "See the calculation",
        text: "The hazard comes from the hail zone, a licensed provider or a CAPE proxy. The expected annual loss is shown with its formula, its sources and its weakest assumptions for every location. It is a screening estimate, not a pricing decision.",
        alt: "Three figures for one location: expected hail loss per year, vehicles and exposure. Below them the formula: 65 vehicles × 0.00441 damages per vehicle and year × €4,709 = €1,349.",
      },
    },
    model: {
      result: "4.9% total count error on the 20 best-labelled test sites, none of them used for training.",
      open: "View on Hugging Face",
    },
    more: {
      dashboard: {
        title: "Map & dashboard",
        text: "KPIs, charts and the full calculation for every location.",
      },
      memo: {
        title: "AI underwriting memo",
        text: "Memos, portfolio chat and dashboards are optional and work with a local model, OpenAI, Claude, Gemini or a custom endpoint.",
      },
      local: {
        title: "Local & private",
        text: "SQLite on your machine. No accounts, no telemetry.",
      },
    },
  },
  de: {
    title: "Von der Adressliste zum Underwriting-Memo",
    steps: {
      boundary: {
        title: "Gelände finden",
        text: "Flurstücke werden zu einem Gelände verbunden, geleitet davon, wo die Fahrzeuge stehen. Jeder Umriss hat einen Konfidenzwert und Prüfgründe. Du bestätigst ihn oder zeichnest ihn auf der Karte neu.",
        alt: "Luftbild mit umrissenem Gelände und einem Punkt auf jedem gezählten Fahrzeug. Darunter: Flurstücke des Standorts, 4.110 m², 75 % Konfidenz.",
      },
      vehicles: {
        title: "Fahrzeuge zählen",
        text: "Ein auf Autohaus-Grundstücken trainiertes Erkennungsmodell zählt die Fahrzeuge auf dem Luftbild, auf deinem Computer. Jede Zählung nennt Bildquelle, Aufnahmedatum und Auflösung, und du kannst sie von Hand korrigieren.",
        alt: "Ausschnitt des Luftbilds: ein Punkt auf jedem Fahrzeug innerhalb der Grundstücksgrenze, keiner auf den Autos des Nachbarparkplatzes.",
      },
      hail: {
        title: "Rechnung nachvollziehen",
        text: "Die Gefährdung kommt aus der Hagelzone, von einem lizenzierten Anbieter oder aus einem CAPE-Proxy. Der erwartete Jahresschaden steht für jeden Standort mit Formel, Quellen und den schwächsten Annahmen da. Er ist eine Screening-Schätzung, keine Tarifentscheidung.",
        alt: "Drei Kennzahlen für einen Standort: erwarteter Hagelschaden pro Jahr, Fahrzeuge und Exposure. Darunter die Formel: 65 Fahrzeuge × 0,00441 Schäden je Fahrzeug und Jahr × 4.709 € = 1.349 €.",
      },
    },
    model: {
      result: "4,9 % Zählfehler insgesamt auf den 20 am besten gelabelten Teststandorten, keiner davon aus dem Training.",
      open: "Auf Hugging Face ansehen",
    },
    more: {
      dashboard: {
        title: "Karte & Dashboard",
        text: "Kennzahlen, Diagramme und die vollständige Berechnung je Standort.",
      },
      memo: {
        title: "KI-Underwriting-Memo",
        text: "Memos, Portfolio-Chat und Dashboards sind optional und laufen mit lokalem Modell, OpenAI, Claude, Gemini oder eigenem Endpunkt.",
      },
      local: {
        title: "Lokal & privat",
        text: "SQLite auf deinem Rechner. Kein Konto, keine Telemetrie.",
      },
    },
  },
  fr: {
    title: "De la liste d’adresses à la note de souscription",
    steps: {
      boundary: {
        title: "Trouver le site",
        text: "Les parcelles cadastrales sont réunies en un seul site, en suivant l’emplacement des véhicules. Chaque contour a un indice de confiance et des motifs de vérification. Vous le confirmez ou le redessinez sur la carte.",
        alt: "Image aérienne avec le site délimité et un point sur chaque véhicule compté. En dessous : parcelles du site, 4 110 m², confiance 75 %.",
      },
      vehicles: {
        title: "Compter les véhicules",
        text: "Un modèle de détection entraîné sur des terrains de concessionnaires compte les véhicules sur l’image aérienne, sur votre ordinateur. Chaque comptage indique la source de l’image, sa date et sa résolution, et vous pouvez le corriger à la main.",
        alt: "Gros plan de l’image aérienne : un point sur chaque véhicule à l’intérieur de la limite du site, aucun sur les voitures du parking voisin.",
      },
      hail: {
        title: "Suivre le calcul",
        text: "L’aléa vient de la zone de grêle, d’un fournisseur sous licence ou d’un proxy CAPE. La perte annuelle attendue est affichée pour chaque site avec sa formule, ses sources et ses hypothèses les plus fragiles. C’est une estimation de screening, pas une décision de tarification.",
        alt: "Trois valeurs pour un site : perte de grêle attendue par an, véhicules et exposition. En dessous, la formule : 65 véhicules × 0,00441 dommage par véhicule et par an × 4 709 € = 1 349 €.",
      },
    },
    model: {
      result: "4,9 % d’erreur totale de comptage sur les 20 sites de test les mieux annotés, aucun utilisé pour l’entraînement.",
      open: "Voir sur Hugging Face",
    },
    more: {
      dashboard: {
        title: "Carte & tableau de bord",
        text: "Indicateurs, graphiques et le calcul complet pour chaque site.",
      },
      memo: {
        title: "Note de souscription IA",
        text: "Notes, chat et tableaux de bord sont optionnels et fonctionnent avec un modèle local, OpenAI, Claude, Gemini ou un point d’accès personnalisé.",
      },
      local: {
        title: "Local & privé",
        text: "SQLite sur votre machine. Sans compte, sans télémétrie.",
      },
    },
  },
};

export function Features(): React.JSX.Element {
  const t = T[useLang()];
  return (
    <Section id="features" title={t.title}>
      <ol className="divide-y">
        {STEPS.map((step, i) => (
          <li
            key={step.key}
            id={`step-${step.key}`}
            className="grid scroll-mt-14 gap-6 py-10 first:pt-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-12"
          >
            <div className="flex flex-col gap-3">
              <h3 className="text-xl font-semibold tracking-tight">
                <span className="text-muted-foreground mr-3 tabular-nums">{i + 1}</span>
                {t.steps[step.key].title}
              </h3>
              <p className="text-muted-foreground leading-relaxed text-pretty">
                {t.steps[step.key].text}
              </p>
              {step.key === "vehicles" && (
                <div className="mt-3 flex flex-col items-start gap-3 border-l-2 pl-4">
                  <div className="flex flex-col gap-1">
                    <p className="font-medium">Dealer Vehicles OBB</p>
                    <p className="text-muted-foreground text-sm leading-relaxed text-pretty">
                      {t.model.result}
                    </p>
                  </div>
                  <Button variant="outline" size="sm" asChild>
                    <a href={MODEL_URL}>
                      {t.model.open}
                      <ArrowUpRight />
                    </a>
                  </Button>
                </div>
              )}
            </div>
            <LiveDemo scene={step.scene} alt={t.steps[step.key].alt} />
          </li>
        ))}
      </ol>

      <dl className="grid gap-x-12 gap-y-8 border-t pt-10 sm:grid-cols-3">
        {MORE.map((key) => (
          <div key={key} className="flex flex-col gap-2">
            <dt className="font-medium">{t.more[key].title}</dt>
            <dd className="text-muted-foreground text-sm leading-relaxed">
              {t.more[key].text}
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}
