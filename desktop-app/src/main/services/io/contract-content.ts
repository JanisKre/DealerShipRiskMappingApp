import { hailDefaultsText } from "./export-content";
import type {
  AnalyzedDealership,
  DealershipInput,
  RiskParameters,
  Session,
} from "@shared/types";
import {
  PROTECTION_QUESTIONS,
  protectionState,
  resolveAnswer,
  type ProtectionState,
  type ThresholdTable,
} from "@shared/site-questions";
import {
  appliedTerms,
  contractTerms,
  DECLARED_VALUE_TOLERANCE,
  declaredVsCounted,
  exposureSource,
  hailCalibration,
  isCountUnavailable,
  siteRiskParameters,
  type DeclaredVsCounted,
  type ExposureSource,
  type HailCalibrationStatus,
} from "@shared/risk-math";
import { countedNoVehicles, hasEalBasis } from "@shared/estimates";
import { isDeclined, withoutDeclined } from "@shared/review-scope";
import {
  riskParametersId,
  riskParametersStale,
} from "@shared/risk-parameters-id";
import {
  unlocatedRows,
  unlocatedSumInsured,
  type UnlocatedReason,
} from "@shared/unlocated-rows";
import type { ExportLocale } from "./export-content";
import { formatters, localizeIsoDates } from "./report-format";

/**
 * The contract side of the reports: what an underwriter needs to recompute
 * an exposure from the file (value per vehicle and its origin) and to file
 * it (sum insured, deductible, contract number, protection), the declared
 * against the counted value, the rows without a location, and the check
 * that all results were computed with the parameters the report prints
 * (UW-7, UW-8, UW-16, UW-17, UW-21, VB-4, KR-5).
 */

interface ContractLabels {
  contractTitle: string;
  contractId: string;
  business: string;
  existing: string;
  fresh: string;
  sumInsured: string;
  limit: string;
  deductible: string;
  notInNet: string;
  protection: string;
  protectionState: Record<ProtectionState, string>;
  protectionKinds: Record<(typeof PROTECTION_QUESTIONS)[number], string>;
  declaredVehicles: string;
  declaredShort: (count: string) => string;
  countedShort: (count: string) => string;
  valuePerVehicle: string;
  /** The CSV import reads this wording back (PORTFOLIO_VALUE there). */
  valueSource: Record<VehicleValueSource, string>;
  /** For the narrow column of the PDF. */
  valueSourceShort: Record<VehicleValueSource, string>;
  exposureSourceTitle: string;
  exposureSource: Record<ExposureSource, string>;
  fromSumInsured: string;
  image: (date: string) => string;
  imageUndated: string;
  /** Short column heading of the boundary source. */
  boundary: string;
  estimated: string;
  confidence: string;
  sum: string;
  sumWithoutDeclined: string;
  sumInsuredTotal: string;
  sumInsuredCoverage: (withValue: number, sites: number) => string;
  netEal: string;
  /** What the net EAL was reduced by (`netEalHint`). */
  netEalTerms: Record<ReturnType<typeof appliedTerms>, string>;
  netEalTextLeftOut: (sites: number, single: boolean) => string;
  calibration: string;
  calibrationStatus: Record<HailCalibrationStatus, string>;
  /** Introduces the parameters that still are shipped defaults. */
  stillDefault: string;
  /** Follows a recorded hail protection: the EAL does not use it. */
  protectionNotInEal: string;
  /** The same as a line of the methodology. */
  protectionLine: string;
  author: string;
  noEalNotCounted: string;
  noEalZeroCounted: string;
  noEalDeclaredNotCounted: string;
  noEalDeclaredZeroCounted: string;
  /** Without the reason, where the exposure cell names it already. */
  noEalShort: string;
  zeroCounted: string;
  /** No aerial image could be loaded, so nothing was counted. */
  noImage: string;
  noEalNoImage: string;
  noEalDeclaredNoImage: string;
  comparisonTitle: string;
  comparisonHead: readonly string[];
  indication: Record<DeclaredVsCounted["indication"], string>;
  comparisonNone: string;
  comparisonNote: (compared: number, sites: number) => string;
  unlocatedTitle: string;
  unlocatedHead: readonly string[];
  unlocatedReason: Record<UnlocatedReason, string>;
  unlocatedStatus: string;
  unlocatedSummary: string;
  unlocatedLine: (rows: number, sum: string | null) => string;
  unlocatedNote: string;
  parametersId: string;
  parametersCurrent: string;
  unknown: string;
  parametersLine: (id: string) => string;
  parametersStale: (stale: number, sites: number, names: string) => string;
  parametersUnknown: (unknown: number) => string;
  /** The same warning for the report of one site. */
  siteParametersStale: string;
  rounding: string;
  stockRange: string;
  deductibleTextLine: (sites: number) => string;
  exposureDeclaredLine: (sites: number) => string;
  andMore: (count: number) => string;
}

export type VehicleValueSource = "portfolio" | "site";

const TOLERANCE = Math.round(DECLARED_VALUE_TOLERANCE * 100);

const LABELS: Record<ExportLocale, ContractLabels> = {
  de: {
    contractTitle: "Vertragsdaten",
    contractId: "Vertragsnummer / Standort-ID",
    business: "Geschäftsart",
    existing: "Bestandsgeschäft",
    fresh: "Neugeschäft",
    sumInsured: "Versicherungssumme",
    limit: "Höchstentschädigung",
    deductible: "Selbstbehalt",
    notInNet: "nicht in der Netto-EAL",
    protection: "Hagelschutz",
    protectionState: {
      seen: "erkennbar",
      notSeen: "nicht erkennbar",
      unclear: "unklar",
      unanswered: "nicht erfasst",
    },
    protectionKinds: {
      hailNet: "Hagelnetz",
      canopy: "Überdachung",
      parkingStructure: "Parkhaus/Parkdeck",
    },
    declaredVehicles: "Fahrzeuge gemeldet",
    declaredShort: (count) => `gemeldet: ${count}`,
    countedShort: (count) => `verwendet: ${count}`,
    valuePerVehicle: "Wert je Fahrzeug",
    valueSource: { portfolio: "Portfoliowert", site: "Standortwert" },
    valueSourceShort: { portfolio: "Portfoliowert", site: "Standortwert" },
    exposureSourceTitle: "Herkunft Exposure",
    exposureSource: {
      manual: "manuelle Zählung",
      detected: "Zählung im Luftbild",
      declared: "Versicherungssumme",
      areaEstimate: "Flächenschätzung",
      none: "keine Angabe",
    },
    fromSumInsured: "aus Vers.-Summe",
    image: (date) => `Bild vom ${date}`,
    imageUndated: "Bilddatum unbekannt",
    boundary: "Grenze",
    estimated: "geschätzt",
    confidence: "Konfidenz",
    sum: "Summe",
    sumWithoutDeclined: "Summe ohne abgelehnte Standorte",
    sumInsuredTotal: "Versicherungssumme gesamt",
    sumInsuredCoverage: (n, m) => `Angabe an ${n} von ${m} Standorten`,
    netEal: "Hagel-EAL netto / Jahr",
    netEalTerms: {
      both: "nach Selbstbehalt und Höchstentschädigung je Ereignis",
      deductible: "nach Selbstbehalt je Ereignis",
      limit: "nach Höchstentschädigung je Ereignis",
      none: "kein Selbstbehalt und keine Höchstentschädigung als Betrag, gleich brutto",
    },
    netEalTextLeftOut: (n, single) =>
      single
        ? "Selbstbehalt als Text nicht abgezogen"
        : `Selbstbehalt als Text an ${n === 1 ? "1 Standort" : `${n} Standorten`} nicht abgezogen`,
    calibration: "Kalibrierung der Hagelparameter",
    stillDefault: "weiterhin Standardwerte",
    protectionNotInEal: "erfasst, nicht in der EAL berücksichtigt",
    protectionLine:
      "Hagelschutz (Hagelnetz, Überdachung, Parkhaus) ist erfasst, aber nicht in der Hagel-EAL berücksichtigt: Sie rechnet mit allen gezählten Fahrzeugen.",
    calibrationStatus: {
      placeholder: "Standardwerte (PLZ-Schadentabelle), nicht kalibriert",
      own: "eigene Werte, nicht an Schadendaten kalibriert",
      calibrated: "kalibriert",
    },
    author: "Erstellt von",
    noEalNotCounted: "keine Fahrzeugzahl",
    noEalZeroCounted: "keine EAL: 0 Fahrzeuge gezählt",
    noEalDeclaredNotCounted:
      "keine EAL: Fahrzeuge nicht gezählt (Exposure aus Versicherungssumme)",
    noEalDeclaredZeroCounted:
      "keine EAL: 0 Fahrzeuge gezählt (Exposure aus Versicherungssumme)",
    noEalShort: "keine EAL: Fahrzeuge nicht gezählt",
    zeroCounted: "0 Fahrzeuge gezählt",
    noImage: "nicht gezählt, Luftbild nicht verfügbar",
    noEalNoImage: "keine EAL: nicht gezählt, Luftbild nicht verfügbar",
    noEalDeclaredNoImage:
      "keine EAL: nicht gezählt, Luftbild nicht verfügbar (Exposure aus Versicherungssumme)",
    comparisonTitle: "Versicherungssumme und gezählter Wert",
    comparisonHead: [
      "Standort",
      "Versicherungssumme",
      "Gezählter Wert",
      "Abweichung",
      "in % der Summe",
      "Einordnung",
    ],
    indication: {
      under: "mehr gezählt als angegeben – mögliche Unterversicherung",
      over: "weniger gezählt als angegeben",
      match: `stimmt im Rahmen von ±${TOLERANCE} % überein`,
    },
    comparisonNone:
      "Kein Standort hat sowohl eine Versicherungssumme als auch eine Fahrzeugzählung.",
    comparisonNote: (n, m) =>
      `Verglichen sind ${n} von ${m} Standorten: nur solche mit Versicherungssumme und Fahrzeugzählung. Gezählt wird an einem Aufnahmetag; Fahrzeuge in Gebäuden sind nicht enthalten.`,
    unlocatedTitle: "Nicht verortete Zeilen (in keiner Summe enthalten)",
    unlocatedHead: [
      "Name / Adresse",
      "Vertragsnummer",
      "Geschäftsart",
      "Versicherungssumme",
      "Höchstentschädigung",
      "Selbstbehalt",
      "Grund",
    ],
    unlocatedReason: {
      notFound: "Adresse nicht gefunden",
      failed: "Analyse fehlgeschlagen",
      waiting: "noch nicht analysiert",
    },
    unlocatedStatus: "nicht verortet",
    unlocatedSummary: "Nicht verortet",
    unlocatedLine: (rows, sum) =>
      `${rows === 1 ? "1 gemeldete Zeile" : `${rows} gemeldete Zeilen`}${sum ? `, Versicherungssumme ${sum}` : ", ohne Versicherungssumme"} – in keiner Summe enthalten`,
    unlocatedNote:
      "Diese gemeldeten Zeilen haben keinen Standort auf der Karte und sind nicht bewertet.",
    parametersId: "Parameter-ID",
    parametersCurrent: "Mit aktuellen Parametern gerechnet",
    unknown: "unbekannt",
    parametersLine: (id) =>
      `Parametersatz des Portfolios: ${id}. Standorte mit eigenem Wert je Fahrzeug tragen eine davon abgeleitete Parameter-ID.`,
    parametersStale: (n, m, names) =>
      `Achtung, unterschiedliche Parametersätze: ${n} von ${m} Ergebnissen sind mit anderen als den hier genannten Parametern gerechnet (${names}). Summen und Vergleiche sind bis zur Neuberechnung nicht einheitlich.`,
    parametersUnknown: (n) =>
      `${n === 1 ? "1 Ergebnis stammt" : `${n} Ergebnisse stammen`} aus einer älteren App-Version ohne Parameter-ID; der verwendete Parametersatz ist nicht nachweisbar.`,
    siteParametersStale:
      "Achtung: Dieses Ergebnis ist mit anderen als den aktuellen Parametern des Portfolios gerechnet; Wert je Fahrzeug und Netto-EAL passen erst nach einer Neuberechnung dazu.",
    rounding:
      "Beträge sind auf ganze Euro gerundet; Summen entstehen aus ungerundeten Werten und können um wenige Euro abweichen.",
    stockRange:
      "EAL-Spanne: niedrigste und höchste Fahrzeugzahl der ausgewerteten Archivbilder; leer, wo keine Bildreihe ausgewertet ist.",
    deductibleTextLine: (n) =>
      `Bei ${n === 1 ? "1 Standort" : `${n} Standorten`} ist ein Selbstbehalt als Text angegeben, mit dem die App nicht rechnen kann; er ist in der Netto-EAL nicht berücksichtigt.`,
    exposureDeclaredLine: (n) =>
      `Bei ${n === 1 ? "1 Standort" : `${n} Standorten`} ist das Exposure die Versicherungssumme, weil keine Fahrzeuge gezählt sind; dort gibt es keine EAL.`,
    andMore: (n) => `und ${n} weitere`,
  },
  en: {
    contractTitle: "Contract data",
    contractId: "Contract number / site ID",
    business: "Business type",
    existing: "existing business",
    fresh: "new business",
    sumInsured: "Sum insured",
    limit: "Maximum indemnity",
    deductible: "Deductible",
    notInNet: "not in the net EAL",
    protection: "Hail protection",
    protectionState: {
      seen: "seen",
      notSeen: "not seen",
      unclear: "unclear",
      unanswered: "not recorded",
    },
    protectionKinds: {
      hailNet: "hail nets",
      canopy: "canopies",
      parkingStructure: "parking deck",
    },
    declaredVehicles: "Vehicles reported",
    declaredShort: (count) => `reported: ${count}`,
    countedShort: (count) => `used: ${count}`,
    valuePerVehicle: "Value per vehicle",
    valueSource: { portfolio: "portfolio value", site: "site value" },
    valueSourceShort: { portfolio: "portfolio value", site: "site value" },
    exposureSourceTitle: "Exposure basis",
    exposureSource: {
      manual: "manual count",
      detected: "count on the aerial image",
      declared: "sum insured",
      areaEstimate: "area estimate",
      none: "not stated",
    },
    fromSumInsured: "from sum insured",
    image: (date) => `image of ${date}`,
    imageUndated: "image date unknown",
    boundary: "Boundary",
    estimated: "estimated",
    confidence: "Confidence",
    sum: "Total",
    sumWithoutDeclined: "Total without declined sites",
    sumInsuredTotal: "Total sum insured",
    sumInsuredCoverage: (n, m) => `stated for ${n} of ${m} sites`,
    netEal: "Net hail EAL / year",
    netEalTerms: {
      both: "after deductible and maximum indemnity per event",
      deductible: "after deductible per event",
      limit: "after maximum indemnity per event",
      none: "no deductible or maximum indemnity as an amount, equal to gross",
    },
    netEalTextLeftOut: (n, single) =>
      single
        ? "deductible stated as text not taken off"
        : `deductible stated as text at ${n === 1 ? "1 site" : `${n} sites`} not taken off`,
    calibration: "Calibration of the hail parameters",
    stillDefault: "still default values",
    protectionNotInEal: "recorded, not considered in the EAL",
    protectionLine:
      "Hail protection (hail net, canopy, parking structure) is recorded but not considered in the hail EAL, which counts every vehicle on the lot.",
    calibrationStatus: {
      placeholder: "default values (postcode loss table), not calibrated",
      own: "own values, not calibrated against loss data",
      calibrated: "calibrated",
    },
    author: "Created by",
    noEalNotCounted: "no vehicle count",
    noEalZeroCounted: "no EAL: 0 vehicles counted",
    noEalDeclaredNotCounted:
      "no EAL: vehicles not counted (exposure from the sum insured)",
    noEalDeclaredZeroCounted:
      "no EAL: 0 vehicles counted (exposure from the sum insured)",
    noEalShort: "no EAL: vehicles not counted",
    zeroCounted: "0 vehicles counted",
    noImage: "not counted, image unavailable",
    noEalNoImage: "no EAL: not counted, image unavailable",
    noEalDeclaredNoImage:
      "no EAL: not counted, image unavailable (exposure from the sum insured)",
    comparisonTitle: "Sum insured and counted value",
    comparisonHead: [
      "Site",
      "Sum insured",
      "Counted value",
      "Difference",
      "in % of the sum",
      "Reading",
    ],
    indication: {
      under: "more counted than declared – possible under-insurance",
      over: "less counted than declared",
      match: `matches within ±${TOLERANCE}%`,
    },
    comparisonNone: "No site has both a sum insured and a vehicle count.",
    comparisonNote: (n, m) =>
      `Compares ${n} of ${m} sites: only those with a sum insured and a vehicle count. The count is from one image day; vehicles inside buildings are not included.`,
    unlocatedTitle: "Rows without a location (in none of the sums)",
    unlocatedHead: [
      "Name / address",
      "Contract number",
      "Business type",
      "Sum insured",
      "Maximum indemnity",
      "Deductible",
      "Reason",
    ],
    unlocatedReason: {
      notFound: "address not found",
      failed: "analysis failed",
      waiting: "not analyzed yet",
    },
    unlocatedStatus: "not located",
    unlocatedSummary: "Not located",
    unlocatedLine: (rows, sum) =>
      `${rows === 1 ? "1 reported row" : `${rows} reported rows`}${sum ? `, sum insured ${sum}` : ", no sum insured stated"} – in none of the sums`,
    unlocatedNote:
      "These reported rows have no location on the map and are not assessed.",
    parametersId: "Parameter ID",
    parametersCurrent: "Computed with current parameters",
    unknown: "unknown",
    parametersLine: (id) =>
      `Parameter set of the portfolio: ${id}. Sites with their own value per vehicle carry an ID derived from it.`,
    parametersStale: (n, m, names) =>
      `Warning, mixed parameter sets: ${n} of ${m} results were computed with parameters other than those stated here (${names}). Sums and comparisons are not consistent until they are recalculated.`,
    parametersUnknown: (n) =>
      `${n === 1 ? "1 result comes" : `${n} results come`} from an older app version without a parameter ID; the parameter set used cannot be shown.`,
    siteParametersStale:
      "Warning: this result was computed with parameters other than the portfolio's current ones; value per vehicle and net EAL match it only after a recalculation.",
    rounding:
      "Amounts are rounded to whole euros; sums are formed from unrounded values and can differ by a few euros.",
    stockRange:
      "EAL range: lowest and highest vehicle count of the evaluated archive images; empty where no image series was evaluated.",
    deductibleTextLine: (n) =>
      `${n === 1 ? "1 site states" : `${n} sites state`} a deductible as text the app cannot calculate with; it is not considered in the net EAL.`,
    exposureDeclaredLine: (n) =>
      `At ${n === 1 ? "1 site" : `${n} sites`} the exposure is the sum insured because no vehicles are counted; there is no EAL there.`,
    andMore: (n) => `and ${n} more`,
  },
  fr: {
    contractTitle: "Données contractuelles",
    contractId: "Numéro de contrat / ID du site",
    business: "Type d’affaire",
    existing: "portefeuille existant",
    fresh: "affaire nouvelle",
    sumInsured: "Somme assurée",
    limit: "Indemnité maximale",
    deductible: "Franchise",
    notInNet: "hors EAL nette",
    protection: "Protection grêle",
    protectionState: {
      seen: "visible",
      notSeen: "non visible",
      unclear: "incertaine",
      unanswered: "non renseignée",
    },
    protectionKinds: {
      hailNet: "filets anti-grêle",
      canopy: "auvents",
      parkingStructure: "parking à étages",
    },
    declaredVehicles: "Véhicules déclarés",
    declaredShort: (count) => `déclarés : ${count}`,
    countedShort: (count) => `utilisés : ${count}`,
    valuePerVehicle: "Valeur par véhicule",
    valueSource: {
      portfolio: "valeur du portefeuille",
      site: "valeur du site",
    },
    valueSourceShort: { portfolio: "portefeuille", site: "site" },
    exposureSourceTitle: "Base de l’exposition",
    exposureSource: {
      manual: "comptage manuel",
      detected: "comptage sur l’image aérienne",
      declared: "somme assurée",
      areaEstimate: "estimation d’après la surface",
      none: "non indiquée",
    },
    fromSumInsured: "d’après la somme assurée",
    image: (date) => `image du ${date}`,
    imageUndated: "date de l’image inconnue",
    boundary: "Limite",
    estimated: "estimée",
    confidence: "Confiance",
    sum: "Total",
    sumWithoutDeclined: "Total sans les sites refusés",
    sumInsuredTotal: "Somme assurée totale",
    sumInsuredCoverage: (n, m) => `indiquée pour ${n} des ${m} sites`,
    netEal: "EAL grêle nette / an",
    netEalTerms: {
      both: "après franchise et indemnité maximale par événement",
      deductible: "après franchise par événement",
      limit: "après indemnité maximale par événement",
      none: "ni franchise ni indemnité maximale en montant, égale au brut",
    },
    netEalTextLeftOut: (n, single) =>
      single
        ? "franchise indiquée en texte non déduite"
        : `franchise indiquée en texte pour ${n === 1 ? "1 site" : `${n} sites`} non déduite`,
    calibration: "Calibrage des paramètres de grêle",
    stillDefault: "encore des valeurs par défaut",
    protectionNotInEal: "enregistrée, non prise en compte dans l’EAL",
    protectionLine:
      "La protection grêle (filet, auvent, parking couvert) est enregistrée mais non prise en compte dans l’EAL grêle, qui compte tous les véhicules du site.",
    calibrationStatus: {
      placeholder:
        "valeurs par défaut (tableau par code postal), non calibrées",
      own: "valeurs propres, non calibrées sur des données de sinistres",
      calibrated: "calibrés",
    },
    author: "Établi par",
    noEalNotCounted: "aucun nombre de véhicules",
    noEalZeroCounted: "pas d’EAL : 0 véhicule compté",
    noEalDeclaredNotCounted:
      "pas d’EAL : véhicules non comptés (exposition d’après la somme assurée)",
    noEalDeclaredZeroCounted:
      "pas d’EAL : 0 véhicule compté (exposition d’après la somme assurée)",
    noEalShort: "pas d’EAL : véhicules non comptés",
    zeroCounted: "0 véhicule compté",
    noImage: "non compté, image indisponible",
    noEalNoImage: "pas d’EAL : non compté, image indisponible",
    noEalDeclaredNoImage:
      "pas d’EAL : non compté, image indisponible (exposition d’après la somme assurée)",
    comparisonTitle: "Somme assurée et valeur comptée",
    comparisonHead: [
      "Site",
      "Somme assurée",
      "Valeur comptée",
      "Écart",
      "en % de la somme",
      "Lecture",
    ],
    indication: {
      under: "plus compté que déclaré – sous-assurance possible",
      over: "moins compté que déclaré",
      match: `concorde à ±${TOLERANCE} % près`,
    },
    comparisonNone:
      "Aucun site n’a à la fois une somme assurée et un comptage de véhicules.",
    comparisonNote: (n, m) =>
      `Comparaison de ${n} des ${m} sites : uniquement ceux avec une somme assurée et un comptage. Le comptage porte sur un seul jour de prise de vue ; les véhicules à l’intérieur des bâtiments ne sont pas inclus.`,
    unlocatedTitle: "Lignes non localisées (dans aucun total)",
    unlocatedHead: [
      "Nom / adresse",
      "Numéro de contrat",
      "Type d’affaire",
      "Somme assurée",
      "Indemnité maximale",
      "Franchise",
      "Motif",
    ],
    unlocatedReason: {
      notFound: "adresse introuvable",
      failed: "échec de l’analyse",
      waiting: "pas encore analysé",
    },
    unlocatedStatus: "non localisé",
    unlocatedSummary: "Non localisé",
    unlocatedLine: (rows, sum) =>
      `${rows === 1 ? "1 ligne déclarée" : `${rows} lignes déclarées`}${sum ? `, somme assurée ${sum}` : ", sans somme assurée"} – dans aucun total`,
    unlocatedNote:
      "Ces lignes déclarées n’ont pas d’emplacement sur la carte et ne sont pas évaluées.",
    parametersId: "ID des paramètres",
    parametersCurrent: "Calculé avec les paramètres actuels",
    unknown: "inconnu",
    parametersLine: (id) =>
      `Jeu de paramètres du portefeuille : ${id}. Les sites ayant leur propre valeur par véhicule portent un ID qui en est dérivé.`,
    parametersStale: (n, m, names) =>
      `Attention, jeux de paramètres différents : ${n} des ${m} résultats ont été calculés avec d’autres paramètres que ceux indiqués ici (${names}). Totaux et comparaisons ne sont pas homogènes avant un nouveau calcul.`,
    parametersUnknown: (n) =>
      `${n === 1 ? "1 résultat provient" : `${n} résultats proviennent`} d’une ancienne version de l’application sans ID des paramètres ; le jeu utilisé ne peut pas être établi.`,
    siteParametersStale:
      "Attention : ce résultat a été calculé avec d’autres paramètres que les paramètres actuels du portefeuille ; la valeur par véhicule et l’EAL nette n’y correspondent qu’après un nouveau calcul.",
    rounding:
      "Les montants sont arrondis à l’euro ; les totaux sont formés à partir de valeurs non arrondies et peuvent différer de quelques euros.",
    stockRange:
      "Fourchette de l’EAL : nombre de véhicules le plus bas et le plus élevé des images d’archive évaluées ; vide sans série d’images évaluée.",
    deductibleTextLine: (n) =>
      `${n === 1 ? "1 site indique" : `${n} sites indiquent`} une franchise sous forme de texte que l’application ne peut pas calculer ; elle n’est pas prise en compte dans l’EAL nette.`,
    exposureDeclaredLine: (n) =>
      `Pour ${n === 1 ? "1 site" : `${n} sites`}, l’exposition est la somme assurée, faute de véhicules comptés ; il n’y a pas d’EAL pour ${n === 1 ? "ce site" : "ces sites"}.`,
    andMore: (n) => `et ${n} autres`,
  },
};

export function contractLabels(locale: ExportLocale): ContractLabels {
  return LABELS[locale];
}

/** The value per vehicle a site is priced with, and where it comes from. */
export function vehicleValue(
  d: Pick<AnalyzedDealership, "vehicleValueEur">,
  parameters: RiskParameters,
): { eur: number; source: VehicleValueSource } {
  return {
    eur: siteRiskParameters(d, parameters).vehicleValueCarEur,
    source:
      d.vehicleValueEur != null && d.vehicleValueEur > 0 ? "site" : "portfolio",
  };
}

/** What the site's exposure rests on; "none" before an analysis. */
export function siteExposureSource(d: AnalyzedDealership): ExposureSource {
  return d.risk ? exposureSource(d.detection, d.assetValue) : "none";
}

/**
 * Why a site has no EAL; "" with one or before the analysis. `short` leaves
 * out that the exposure is the sum insured, for tables whose exposure cell
 * says so.
 */
export function noEalText(
  d: AnalyzedDealership,
  locale: ExportLocale,
  short = false,
): string {
  if (!d.risk || hasEalBasis(d)) return "";
  const L = LABELS[locale];
  if (isCountUnavailable(d.detection))
    return !short && siteExposureSource(d) === "declared"
      ? L.noEalDeclaredNoImage
      : L.noEalNoImage;
  const zero = countedNoVehicles(d);
  if (short && siteExposureSource(d) === "declared")
    return zero ? L.noEalZeroCounted : L.noEalShort;
  if (siteExposureSource(d) === "declared")
    return zero ? L.noEalDeclaredZeroCounted : L.noEalDeclaredNotCounted;
  return zero ? L.noEalZeroCounted : L.noEalNotCounted;
}

/**
 * What stands behind a net EAL: the terms that were applied at any of the
 * sites, and deductibles kept as text, which were not. One wording for the
 * portfolio total and (one site) the site report.
 */
export function netEalHint(
  sites: readonly AnalyzedDealership[],
  locale: ExportLocale,
  single = false,
): string {
  const L = LABELS[locale];
  const terms = sites.map(contractTerms);
  const applied = appliedTerms({
    deductibleEur: Math.max(0, ...terms.map((t) => t.deductibleEur)),
    limitEur: terms.find((t) => t.limitEur != null)?.limitEur ?? null,
  });
  const texts = sites.filter((d) => d.deductibleText?.trim()).length;
  return [
    L.netEalTerms[applied],
    texts > 0 ? L.netEalTextLeftOut(texts, single) : "",
  ]
    .filter(Boolean)
    .join("; ");
}

/**
 * The deductible as stated: the amount the net view uses, and a text the
 * app cannot calculate with, marked as not considered.
 */
export function deductibleText(
  d: Pick<DealershipInput, "deductibleEur" | "deductibleText">,
  locale: ExportLocale,
  eur: (n: number) => string = formatters(locale).eur,
): string {
  const text = d.deductibleText?.trim();
  return [
    d.deductibleEur != null ? eur(d.deductibleEur) : "",
    text ? `${text} (${LABELS[locale].notInNet})` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Hail protection from the site questions: which kind, or the state. */
export function protectionText(
  d: Pick<AnalyzedDealership, "siteAnswers">,
  locale: ExportLocale,
  thresholds?: ThresholdTable,
): string {
  const L = LABELS[locale];
  const kinds = PROTECTION_QUESTIONS.filter(
    (id) => resolveAnswer(d.siteAnswers, id, thresholds).value === "yes",
  ).map((id) => L.protectionKinds[id]);
  return kinds.length > 0
    ? kinds.join(", ")
    : L.protectionState[protectionState(d.siteAnswers, thresholds)];
}

/** Whether a hail protection is recorded for the site. */
export function hasProtection(
  d: Pick<AnalyzedDealership, "siteAnswers">,
  thresholds?: ThresholdTable,
): boolean {
  return PROTECTION_QUESTIONS.some(
    (id) => resolveAnswer(d.siteAnswers, id, thresholds).value === "yes",
  );
}

/** As in the app: a site not marked as existing is new business. */
export function businessText(
  d: Pick<DealershipInput, "insured">,
  locale: ExportLocale,
): string {
  return d.insured === true ? LABELS[locale].existing : LABELS[locale].fresh;
}

/** The calibration status of the parameters in a few words. */
export function calibrationStatusText(
  parameters: RiskParameters,
  locale: ExportLocale,
): string {
  const calibration = hailCalibration(parameters);
  const documented = [calibration.source, calibration.date]
    .filter(Boolean)
    .join(", ");
  const defaults = hailDefaultsText(calibration.defaults, locale);
  return `${LABELS[locale].calibrationStatus[calibration.status]}${
    documented && calibration.status !== "placeholder"
      ? ` (${localizeIsoDates(documented, locale)})`
      : ""
  }${defaults ? `; ${LABELS[locale].stillDefault}: ${defaults}` : ""}`;
}

/** Sum insured of the sites that count, and how many of them state one. */
export function sumInsuredTotal(sites: readonly AnalyzedDealership[]): {
  totalEur: number;
  withValue: number;
  sites: number;
} {
  const counted = withoutDeclined(sites);
  const stated = counted.filter((d) => d.assetValue != null);
  return {
    totalEur: stated.reduce((sum, d) => sum + (d.assetValue ?? 0), 0),
    withValue: stated.length,
    sites: counted.length,
  };
}

/** "Total", or "Total without declined sites" when there are some. */
export function sumLabel(
  sites: readonly AnalyzedDealership[],
  locale: ExportLocale,
): string {
  return sites.some(isDeclined)
    ? LABELS[locale].sumWithoutDeclined
    : LABELS[locale].sum;
}

/** The section "sum insured and counted value" as text cells. */
export function comparisonTable(
  sites: readonly AnalyzedDealership[],
  locale: ExportLocale,
): { rows: string[][]; foot: string[] | null; note: string } {
  const L = LABELS[locale];
  const f = formatters(locale);
  const signed = (n: number, text: (abs: number) => string): string =>
    `${n > 0 ? "+" : n < 0 ? "−" : ""}${text(Math.abs(n))}`;
  const compared = sites.flatMap((d) => {
    const c = declaredVsCounted(d);
    return c ? [{ d, c }] : [];
  });
  const counting = compared.filter(({ d }) => !isDeclined(d));
  const declared = counting.reduce((sum, { c }) => sum + c.declaredEur, 0);
  const counted = counting.reduce((sum, { c }) => sum + c.countedEur, 0);
  return {
    rows: compared.map(({ d, c }) => [
      d.name,
      f.eur(c.declaredEur),
      f.eur(c.countedEur),
      signed(c.differenceEur, f.eur),
      signed(c.differenceEur / c.declaredEur, f.pct),
      L.indication[c.indication],
    ]),
    foot:
      declared > 0
        ? [
            sumLabel(
              compared.map(({ d }) => d),
              locale,
            ),
            f.eur(declared),
            f.eur(counted),
            signed(counted - declared, f.eur),
            signed((counted - declared) / declared, f.pct),
            "",
          ]
        : null,
    note:
      compared.length > 0
        ? L.comparisonNote(compared.length, sites.length)
        : L.comparisonNone,
  };
}

/** The rows without a location as text cells, with one summary line. */
export function unlocatedTable(
  session: Session,
  locale: ExportLocale,
): { line: string; rows: string[][] } | null {
  const rows = unlocatedRows(session);
  if (rows.length === 0) return null;
  const L = LABELS[locale];
  const f = formatters(locale);
  const sum = unlocatedSumInsured(rows);
  return {
    line: L.unlocatedLine(
      rows.length,
      sum.withValue > 0 ? f.eur(sum.totalEur) : null,
    ),
    rows: rows.map(({ input, reason }) => [
      [input.name, input.address].filter(Boolean).join("\n"),
      input.contractId ?? "—",
      businessText(input, locale),
      input.assetValue != null ? f.eur(input.assetValue) : "—",
      input.productLimitEur != null ? f.eur(input.productLimitEur) : "—",
      deductibleText(input, locale) || "—",
      L.unlocatedReason[reason],
    ]),
  };
}

/**
 * Whether a result was computed with the parameters the report prints:
 * unknown (null) for results stored before the parameter ID existed.
 */
export function computedWithCurrent(
  d: AnalyzedDealership,
  parameters: RiskParameters,
): boolean | null {
  if (d.risk?.parametersId == null) return null;
  return !riskParametersStale(d, parameters);
}

/** Site names quoted in the warning before "and n more". */
const WARNING_NAMES = 5;

/**
 * Method lines about parameter sets: a warning when results of different or
 * outdated sets are mixed, otherwise only the ID of the set in force.
 */
export function parameterSetLines(
  session: Session,
  parameters: RiskParameters,
  locale: ExportLocale,
): string[] {
  const L = LABELS[locale];
  const scored = session.dealerships.filter((d) => d.risk);
  const stale = scored.filter(
    (d) => computedWithCurrent(d, parameters) === false,
  );
  const unknown = scored.filter(
    (d) => computedWithCurrent(d, parameters) === null,
  ).length;
  const names = stale.slice(0, WARNING_NAMES).map((d) => d.name);
  if (stale.length > names.length)
    names.push(L.andMore(stale.length - names.length));
  return [
    ...(stale.length > 0
      ? [L.parametersStale(stale.length, scored.length, names.join("; "))]
      : []),
    L.parametersLine(riskParametersId(parameters)),
    ...(unknown > 0 ? [L.parametersUnknown(unknown)] : []),
  ];
}

/** Whether any site carries an EAL range from an image series. */
export function hasStockRange(sites: readonly AnalyzedDealership[]): boolean {
  return sites.some((d) => d.risk?.ealBreakdown?.hailDetail?.stockRange);
}

/** Further method lines the contract figures need. */
export function contractMethodLines(
  session: Session,
  locale: ExportLocale,
  thresholds?: ThresholdTable,
): string[] {
  const L = LABELS[locale];
  const texts = session.dealerships.filter((d) => d.deductibleText?.trim());
  const declared = session.dealerships.filter(
    (d) => siteExposureSource(d) === "declared",
  );
  const unlocated = unlocatedTable(session, locale);
  return [
    ...(unlocated ? [`${L.unlocatedSummary}: ${unlocated.line}.`] : []),
    ...(declared.length > 0 ? [L.exposureDeclaredLine(declared.length)] : []),
    ...(texts.length > 0 ? [L.deductibleTextLine(texts.length)] : []),
    ...(hasStockRange(session.dealerships) ? [L.stockRange] : []),
    ...(session.dealerships.some((d) => hasProtection(d, thresholds))
      ? [L.protectionLine]
      : []),
    L.rounding,
  ];
}
