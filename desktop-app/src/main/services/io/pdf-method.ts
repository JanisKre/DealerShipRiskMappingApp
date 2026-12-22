import type { ExportLocale, MethodFacts } from "./export-content";

/**
 * The formula lines of the methodology in words, for the PDF. Its standard
 * fonts have no λ, Σ, ≈, ≥ or ≤; spelled as "lambda", "sum", "~" and ">="
 * the lines did not read as text (UW-10). Excel and the HTML view keep the
 * symbols (`method` in export-content.ts).
 */

type FormulaLine = "eal" | "values" | "net";

export const PLAIN_METHOD: Record<
  ExportLocale,
  Record<FormulaLine, (m: MethodFacts) => string>
> = {
  de: {
    eal: (m) =>
      `Hagel-EAL = Fahrzeugzahl × Hagelereignisse pro Jahr in der Hagelzone × Summe aus Anteil × Schaden je Fahrzeug über die drei Schadenklassen. Gezählt sind die Fahrzeuge auf dem Gelände (Erkennungsmodell oder manuell geprüft); ohne Fahrzeugzahl gibt es keine Hagel-EAL. Die Summe umfasst ${m.withBasis} von ${m.analyzed} analysierten Standorten.`,
    values: (m) =>
      `${m.calibration} Verwendet: Hagelereignisse pro Jahr in Zone 1–6 = ${m.lambdas}; Anteil kleiner/mittlerer/großer Schäden = ${m.shares}; Schaden je Fahrzeug = ${m.severities} €; mittlerer Schaden je Fahrzeug und Ereignis ${m.meanSeverity} €.`,
    net: (m) =>
      `Netto-Sicht: je Ereignis zählt der Schaden abzüglich Selbstbehalt, höchstens bis zur Höchstentschädigung. Die Hagel-EAL netto ist die Häufigkeit je Zone × Summe aus Anteil × Nettoschaden der drei Schadenklassen; eine Näherung, weil die EAL aus Jahresfrequenz × mittlerem Schaden je Klasse entsteht und keine Verteilung der Ereignisschäden kennt. Selbstbehalt und Höchstentschädigung gelten je Ereignis, nicht je Fahrzeug oder Jahr. Schadenszenario = Exposure × ${m.scenarioPct}.`,
  },
  en: {
    eal: (m) =>
      `Hail EAL = number of vehicles × hail events per year in the hail zone × sum of share × loss per vehicle over the three damage classes. Vehicles are those counted on the lot (detection model or manually reviewed); without a vehicle count there is no hail EAL. The total covers ${m.withBasis} of ${m.analyzed} analysed sites.`,
    values: (m) =>
      `${m.calibration} Used: hail events per year in zones 1–6 = ${m.lambdas}; share of small/medium/large damage = ${m.shares}; loss per vehicle = ${m.severities} EUR; mean loss per vehicle and event ${m.meanSeverity} EUR.`,
    net: (m) =>
      `Net view: per event, the loss less the deductible, at most the maximum indemnity. The net hail EAL is the frequency per zone × sum of share × net loss over the three damage classes; an approximation, because the EAL is an annual frequency × a mean loss per class and knows no distribution of event losses. Deductible and maximum indemnity apply per event, not per vehicle or per year. Loss scenario = exposure × ${m.scenarioPct}.`,
  },
  fr: {
    eal: (m) =>
      `EAL grêle = nombre de véhicules × événements de grêle par an dans la zone × somme des parts × dommage par véhicule sur les trois classes de dommage. Les véhicules sont ceux comptés sur le site (modèle de détection ou vérification manuelle) ; sans nombre de véhicules, pas d’EAL grêle. Le total couvre ${m.withBasis} des ${m.analyzed} sites analysés.`,
    values: (m) =>
      `${m.calibration} Utilisé : événements de grêle par an en zones 1–6 = ${m.lambdas} ; part des dommages petits/moyens/grands = ${m.shares} ; dommage par véhicule = ${m.severities} EUR ; dommage moyen par véhicule et événement ${m.meanSeverity} EUR.`,
    net: (m) =>
      `Vue nette : par événement, le sinistre moins la franchise, au plus l’indemnité maximale. L’EAL grêle nette est la fréquence par zone × somme des parts × dommage net sur les trois classes de dommage ; une approximation, car l’EAL est une fréquence annuelle × un dommage moyen par classe et ne connaît pas la distribution des sinistres par événement. Franchise et indemnité maximale s’appliquent par événement, non par véhicule ni par an. Scénario de sinistre = exposition × ${m.scenarioPct}.`,
  },
};

/** "λ, p und S sind …" → "Häufigkeit, Anteile und Schadenhöhen sind …". */
export function plainCalibration(text: string, locale: ExportLocale): string {
  const names: Record<ExportLocale, string> = {
    de: "Häufigkeiten, Anteile und Schadenhöhen",
    en: "Frequencies, shares and loss amounts",
    fr: "Fréquences, parts et montants de dommage",
  };
  return text
    .replace(/^λ, p (?:und|and|et) S/, names[locale])
    .replace(
      /^(Fréquences.*?) sont des valeurs propres/,
      "$1 : valeurs propres",
    )
    .replace(/^(Fréquences.*?) sont calibrés/, "$1 : calibrés");
}
