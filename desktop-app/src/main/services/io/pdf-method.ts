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
      `Hagel-EAL = Fahrzeugzahl × Hagelschäden je Fahrzeug und Jahr × Summe aus Anteil × Schaden je Fahrzeug über die drei Schadenklassen. Die Häufigkeit ist der Wert der Postleitzahl aus der PLZ-Schadentabelle, sonst der Wert der Hagelzone. Gezählt sind die Fahrzeuge auf dem Gelände (Erkennungsmodell oder manuell geprüft); ohne Fahrzeugzahl gibt es keine Hagel-EAL. Die Summe umfasst ${m.withBasis} von ${m.analyzed} analysierten Standorten.`,
    values: (m) =>
      `${m.calibration} Zonenwerte: Hagelschäden je Fahrzeug und Jahr in Zone 1–6 = ${m.lambdas}; sie gelten, wo die PLZ-Schadentabelle keinen Wert hat oder der Zonenwert geändert wurde (die Häufigkeit je Standort steht in der Standorttabelle unter der Hagelzone). Verwendet: Anteil kleiner/mittlerer/großer Schäden = ${m.shares}; Schaden je Fahrzeug = ${m.severities} €; mittlerer Schaden je beschädigtem Fahrzeug ${m.meanSeverity} €.`,
    net: (m) =>
      `Netto-Sicht: je Ereignis zählt der Schaden abzüglich Selbstbehalt, höchstens bis zur Höchstentschädigung. Die Hagel-EAL netto ist die Häufigkeit × Summe aus Anteil × Nettoschaden der drei Schadenklassen; eine Näherung, weil die EAL aus Jahresfrequenz × mittlerem Schaden je Klasse entsteht und keine Verteilung der Ereignisschäden kennt. Selbstbehalt und Höchstentschädigung gelten je Ereignis, nicht je Fahrzeug oder Jahr. Angenommen ist, dass ein Ereignis alle Fahrzeuge auf dem Gelände trifft. Schadenszenario = Exposure × ${m.scenarioPct}.`,
  },
  en: {
    eal: (m) =>
      `Hail EAL = number of vehicles × hail damages per vehicle and year × sum of share × loss per vehicle over the three damage classes. The frequency is the value of the postcode in the postcode loss table, otherwise of the hail zone. Vehicles are those counted on the lot (detection model or manually reviewed); without a vehicle count there is no hail EAL. The total covers ${m.withBasis} of ${m.analyzed} analyzed sites.`,
    values: (m) =>
      `${m.calibration} Zone values: hail damages per vehicle and year in zones 1–6 = ${m.lambdas}; they apply where the postcode loss table has no value or the zone value was changed (the frequency of each site is in the site table under its hail zone). Used: share of small/medium/large damage = ${m.shares}; loss per vehicle = ${m.severities} EUR; mean loss per damaged vehicle ${m.meanSeverity} EUR.`,
    net: (m) =>
      `Net view: per event, the loss less the deductible, at most the maximum indemnity. The net hail EAL is the frequency × sum of share × net loss over the three damage classes; an approximation, because the EAL is an annual frequency × a mean loss per class and knows no distribution of event losses. Deductible and maximum indemnity apply per event, not per vehicle or per year. An event is assumed to hit every vehicle on the lot. Loss scenario = exposure × ${m.scenarioPct}.`,
  },
  fr: {
    eal: (m) =>
      `EAL grêle = nombre de véhicules × dommages de grêle par véhicule et par an × somme des parts × dommage par véhicule sur les trois classes de dommage. La fréquence est la valeur du code postal dans le tableau de sinistres, sinon celle de la zone de grêle. Les véhicules sont ceux comptés sur le site (modèle de détection ou vérification manuelle) ; sans nombre de véhicules, pas d’EAL grêle. Le total couvre ${m.withBasis} des ${m.analyzed} sites analysés.`,
    values: (m) =>
      `${m.calibration} Valeurs de zone : dommages de grêle par véhicule et par an en zones 1–6 = ${m.lambdas} ; elles s’appliquent là où le tableau de sinistres n’a pas de valeur ou si la valeur de zone a été modifiée (la fréquence de chaque site figure dans le tableau des sites, sous sa zone de grêle). Utilisé : part des dommages petits/moyens/grands = ${m.shares} ; dommage par véhicule = ${m.severities} EUR ; dommage moyen par véhicule endommagé ${m.meanSeverity} EUR.`,
    net: (m) =>
      `Vue nette : par événement, le sinistre moins la franchise, au plus l’indemnité maximale. L’EAL grêle nette est la fréquence × somme des parts × dommage net sur les trois classes de dommage ; une approximation, car l’EAL est une fréquence annuelle × un dommage moyen par classe et ne connaît pas la distribution des sinistres par événement. Franchise et indemnité maximale s’appliquent par événement, non par véhicule ni par an. On suppose qu’un épisode touche tous les véhicules du site. Scénario de sinistre = exposition × ${m.scenarioPct}.`,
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
    .replace(
      /^(Fréquences.*?) sont marqués comme calibrés/,
      "$1 : valeurs marquées comme calibrées",
    );
}
