import { Screenshot, type Shot } from "@/components/screenshot";
import { Section } from "@/components/section";
import { type Localized, useLang } from "@/lib/i18n";

/**
 * The three steps the app does for every location, each with a crop of the
 * real screen. `imgClassName` keeps the crop legible on phones: crops with
 * interface text keep their left part at a readable size, the close-up is cut
 * to a taller frame.
 */
const STEPS = [
  {
    key: "boundary",
    shot: "boundary",
    imgClassName: "max-sm:w-[30rem] max-sm:max-w-none",
  },
  {
    key: "vehicles",
    shot: "vehicles",
    imgClassName: "max-sm:aspect-[3/2] max-sm:object-cover",
  },
  {
    key: "hail",
    shot: "risk",
    imgClassName: "max-sm:w-[36rem] max-sm:max-w-none",
  },
] as const satisfies readonly { key: string; shot: Shot; imgClassName: string }[];

const MORE = ["dashboard", "memo", "local"] as const;

type Step = (typeof STEPS)[number]["key"];
type More = (typeof MORE)[number];

const T: Localized<{
  title: string;
  steps: Record<Step, { title: string; text: string; alt: string }>;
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
        text: "A YOLOv26 model counts the vehicles on aerial imagery. Each count names the image source, its date and its resolution, and you can correct it by hand.",
        alt: "Close-up of the aerial image: a dot on every vehicle inside the lot boundary, none on the cars parked next door.",
      },
      hail: {
        title: "See the calculation",
        text: "The hazard comes from the hail zone, a licensed provider or a CAPE proxy. The expected annual loss is shown with its formula, its sources and its weakest assumptions for every location. It is a screening estimate, not a pricing decision.",
        alt: "Three figures for one location: expected hail loss per year, vehicles and exposure. Below them the formula: 65 vehicles × 0.01 events per year × €2,080 = €1,352.",
      },
    },
    more: {
      dashboard: {
        title: "Map & dashboard",
        text: "KPIs, charts and the full calculation for every location.",
      },
      memo: {
        title: "AI underwriting memo",
        text: "Memos, portfolio chat and dashboards are optional and work with a local model, OpenAI, Claude or a custom endpoint.",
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
        text: "Ein YOLOv26-Modell zählt die Fahrzeuge auf dem Luftbild. Jede Zählung nennt Bildquelle, Aufnahmedatum und Auflösung, und du kannst sie von Hand korrigieren.",
        alt: "Ausschnitt des Luftbilds: ein Punkt auf jedem Fahrzeug innerhalb der Grundstücksgrenze, keiner auf den Autos des Nachbarparkplatzes.",
      },
      hail: {
        title: "Rechnung nachvollziehen",
        text: "Die Gefährdung kommt aus der Hagelzone, von einem lizenzierten Anbieter oder aus einem CAPE-Proxy. Der erwartete Jahresschaden steht für jeden Standort mit Formel, Quellen und den schwächsten Annahmen da. Er ist eine Screening-Schätzung, keine Tarifentscheidung.",
        alt: "Drei Kennzahlen für einen Standort: erwarteter Hagelschaden pro Jahr, Fahrzeuge und Exposure. Darunter die Formel: 65 Fahrzeuge × 0,01 Ereignisse pro Jahr × 2.080 € = 1.352 €.",
      },
    },
    more: {
      dashboard: {
        title: "Karte & Dashboard",
        text: "Kennzahlen, Diagramme und die vollständige Berechnung je Standort.",
      },
      memo: {
        title: "KI-Underwriting-Memo",
        text: "Memos, Portfolio-Chat und Dashboards sind optional und laufen mit lokalem Modell, OpenAI, Claude oder eigenem Endpunkt.",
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
        text: "Un modèle YOLOv26 compte les véhicules sur l’image aérienne. Chaque comptage indique la source de l’image, sa date et sa résolution, et vous pouvez le corriger à la main.",
        alt: "Gros plan de l’image aérienne : un point sur chaque véhicule à l’intérieur de la limite du site, aucun sur les voitures du parking voisin.",
      },
      hail: {
        title: "Suivre le calcul",
        text: "L’aléa vient de la zone de grêle, d’un fournisseur sous licence ou d’un proxy CAPE. La perte annuelle attendue est affichée pour chaque site avec sa formule, ses sources et ses hypothèses les plus fragiles. C’est une estimation de screening, pas une décision de tarification.",
        alt: "Trois valeurs pour un site : perte de grêle attendue par an, véhicules et exposition. En dessous, la formule : 65 véhicules × 0,01 événement par an × 2 080 € = 1 352 €.",
      },
    },
    more: {
      dashboard: {
        title: "Carte & tableau de bord",
        text: "Indicateurs, graphiques et le calcul complet pour chaque site.",
      },
      memo: {
        title: "Note de souscription IA",
        text: "Notes, chat et tableaux de bord sont optionnels et fonctionnent avec un modèle local, OpenAI, Claude ou un point d’accès personnalisé.",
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
            className="grid gap-6 py-10 first:pt-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-12"
          >
            <div className="flex flex-col gap-3">
              <h3 className="text-xl font-semibold tracking-tight">
                <span className="text-muted-foreground mr-3 tabular-nums">{i + 1}</span>
                {t.steps[step.key].title}
              </h3>
              <p className="text-muted-foreground leading-relaxed text-pretty">
                {t.steps[step.key].text}
              </p>
            </div>
            <Screenshot
              shot={step.shot}
              alt={t.steps[step.key].alt}
              imgClassName={step.imgClassName}
            />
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
