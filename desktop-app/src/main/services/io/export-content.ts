import { countingModel } from "@shared/model-release";
import {
  protectionState,
  resolveAll,
  SITE_QUESTION_IDS,
  type AnswerSource,
  type ProtectionState,
  type ThresholdTable,
} from "@shared/site-questions";
import type {
  AnalyzedDealership,
  DealershipChange,
  RiskParameters,
  Session,
} from "@shared/types";
import { version as APP_VERSION } from "../../../../package.json";
import { RISK_MODEL_VERSION } from "@shared/constants";
import {
  displayedHailVehicleSource,
  exposureSource,
  hailCalibration,
  isAreaEstimatedDetection,
  isImageMissing,
  meanHailSeverityEur,
  siteNetHail,
  type HailCalibration,
  zoneRanges,
} from "@shared/risk-math";
import { HAIL_ZONE_MODEL } from "@shared/hail-zones";
import { withoutDeclined } from "@shared/review-scope";
import {
  ealCoverage,
  estimateReasons,
  estimatedExposure,
  hasEalBasis,
} from "@shared/estimates";
import { localIsoDate, localizeIsoDates } from "./report-format";
import { provenanceText } from "@shared/provenance-text";
import { PLAIN_METHOD, plainCalibration } from "./pdf-method";

/**
 * Localised text and per-site provenance for the portfolio exports
 * (PDF, Excel, CSV, read-only HTML). Every export carries the screening
 * qualification, the calibration status of λ/p/S, the EAL coverage, the
 * share of estimated exposure, the net view and the data sources (UW-11,
 * UW-03).
 */

export type ExportLocale = "de" | "en" | "fr";

/** Where the vehicle figure of a site comes from, for the export columns. */
export type VehicleProvenance =
  | "manual"
  | "detected"
  | "areaEstimate"
  | "estimated"
  | "assetValue"
  | "noImage"
  | "none";

export function vehicleProvenance(d: AnalyzedDealership): VehicleProvenance {
  if (d.detection?.manualVehicleCount != null) return "manual";
  if (isAreaEstimatedDetection(d.detection)) return "areaEstimate";
  if (isImageMissing(d.detection)) return "noImage";
  if (!d.risk && !d.detection) return "none";
  return displayedHailVehicleSource(
    d.risk?.ealBreakdown?.hailDetail?.vehicleSource,
    d.detection,
  );
}

const LABELS = {
  de: {
    intl: "de-DE",
    csvSeparator: ";",
    reportTitle: "Hagel-Risikobericht",
    viewTitle: "Hagel-Risikoübersicht (schreibgeschützt)",
    snapshot: "Ansicht zum Zeitpunkt des Exports",
    footer: "Dealership Risk Mapping – statischer Export, keine Live-Daten.",
    clusterScenario: (pct: string) => `Schadenszenario ${pct}`,
    /** Prefix of the net figure under a gross one. */
    net: "netto",
    sourceNames: {
      postcode: `eigenes PLZ-Zonierungsmodell (Stand ${HAIL_ZONE_MODEL.stateDate})`,
      provider: "Hagel-Datenquelle",
      estimated: "geschätzt",
      alkis: "ALKIS-Kataster",
      osm: "OpenStreetMap",
      overture: "Overture Maps",
      aerial: "Luftbild (Fahrzeug-Umriss)",
      fused: "mehrere Quellen",
      synthetic: "geschätzte Grenze (Kreis)",
      manual: "manuell gezeichnet",
    } as Record<string, string>,
    portfolio: "Portfolio",
    created: "Erstellt",
    locations: "Standorte",
    totalExposure: "Gesamt-Exposure",
    totalEal: "Hagel-EAL / Jahr",
    elevated: (zone: number) => `In Hagelzone ≥ ${zone}`,
    clusters: "Kumulationen",
    ealCoverage: (withBasis: number, analyzed: number) =>
      `aus ${withBasis} von ${analyzed} Standorten mit Fahrzeugzahl`,
    /** Second line of the hail zone heading in the PDF: the site's λ. */
    frequencyShort: "Häufigkeit",
    preliminary: "Vorläufig, Analyse unvollständig",
    preliminaryValue: (analyzed: number, total: number) =>
      `${analyzed} von ${total} Standorten analysiert`,
    preliminaryHint: "alle Summen sind unvollständig",
    sharedLots: (sites: number, vehicles: number) =>
      `${sites} Standorte teilen sich ein Gelände, ${vehicles} Fahrzeuge doppelt gezählt`,
    assumedLots: (count: number) =>
      count === 1
        ? "1 Standort ohne erkannte Betriebsfläche (nur Ersatzkreis) nicht mitgezählt"
        : `${count} Standorte ohne erkannte Betriebsfläche (nur Ersatzkreis) nicht mitgezählt`,
    frequencySource: {
      hailModel: "Hagelmodell (Ereignisse am Standort)",
      postcode: "PLZ-Schadentabelle",
      zone: "Wert der Hagelzone",
      provider: "Hagel-Datenquelle",
    },
    estimatedShare: (share: number) => `davon ${share} % geschätzt`,
    declinedNotCounted: (count: number) =>
      count === 1
        ? "davon 1 abgelehnt, nicht in den Summen"
        : `davon ${count} abgelehnt, nicht in den Summen`,
    noEal: "keine Fahrzeugzahl",
    yes: "ja",
    no: "nein",
    dialog: {
      report: "Bericht exportieren",
      view: "Schreibgeschützte Ansicht exportieren",
      portfolioExport: "Portfolio exportieren",
      portfolioImport: "Portfolio importieren",
      screenshot: "Kartenausschnitt speichern",
      portfolioFilter: "Dealership-Risk-Portfolio",
      htmlFilter: "HTML-Datei",
      pngFilter: "PNG-Bild",
    },
    vehicleSource: {
      manual: "manuell geprüft",
      detected: "Luftbild-Erkennung",
      areaEstimate: "Flächenschätzung (nicht in der EAL)",
      estimated: "geschätzt (Altbestand)",
      assetValue: "aus Asset-Wert (Altbestand)",
      noImage: "nicht gezählt, Luftbild nicht verfügbar",
      none: "keine Fahrzeugzahl",
    } satisfies Record<VehicleProvenance, string>,
    columns: {
      name: "Name",
      address: "Adresse",
      lat: "Breite",
      lon: "Länge",
      assetValue: "Versicherungssumme (EUR)",
      machineVehicles: "Fahrzeuge Erkennung/Schätzung",
      manualVehicles: "Fahrzeuge manuell",
      vehicles: "Fahrzeuge verwendet",
      vehicleSource: "Quelle Fahrzeugzahl",
      hailZone: "Hagelzone",
      hailZoneSource: "Quelle Hagelzone",
      exposure: "Exposure (EUR)",
      exposureEstimated: "Exposure geschätzt",
      eal: "Hagel-EAL (EUR/Jahr)",
      ealStatus: "Status Hagel-EAL",
      ealLow: "EAL Spanne niedrig (EUR)",
      ealHigh: "EAL Spanne hoch (EUR)",
      ealNet: "Hagel-EAL netto (EUR/Jahr)",
      scenarioGross: "Schadenszenario brutto (EUR)",
      scenarioNet: "Schadenszenario netto (EUR)",
      boundarySource: "Quelle Betriebsfläche",
      boundaryConfidence: "Konfidenz Grenze",
      confidence: "Konfidenz Ergebnis",
      modelVersion: "Modellversion",
      imageDate: "Bilddatum",
      analysedAt: "Analysedatum",
      boundaryReview: "Prüfung Grenze",
      fallbackUsed: "Rückfallquelle verwendet",
      insured: "Bestandsgeschäft",
      salesPartner: "Vertriebspartner",
      subPortfolio: "Teilportfolio",
      group: "Gruppe",
      contractId: "Vertragsnummer / Standort-ID",
      productLimit: "Höchstentschädigung (EUR)",
      deductible: "Selbstbehalt (EUR)",
      clusterId: "Kumulation",
      vehicleValue: "Wert je Fahrzeug (EUR)",
      vehicleValueSource: "Herkunft Wert je Fahrzeug",
      exposureSource: "Herkunft Exposure",
      deductibleText: "Selbstbehalt lt. Datei (nicht in Netto-EAL)",
      declaredVehicles: "Fahrzeuge gemeldet",
      parametersId: "Parameter-ID",
      parametersCurrent: "Mit aktuellen Parametern gerechnet",
      detectionModel: "Modell der Fahrzeugerkennung",
      appVersion: "App-Version",
      hailFrequency: "λ (Hagelschäden je Fahrzeug und Jahr)",
      hailFrequencySource: "Quelle λ",
    },
    boundaryReview: {
      confirmed: "bestätigt",
      open: "offen",
      none: "",
    },
    ealStatus: {
      ok: "berechnet",
      noCount: "keine Fahrzeugzahl",
      pending: "nicht analysiert",
    },
    methodTitle: "Methodik, Datenquellen und Einschränkungen",
    method: (m: MethodFacts) => [
      "Screening-Schätzung zur Unterstützung des Underwritings – keine Zeichnungs-, Tarif-, Engineering-, Rechts- oder Versicherungsentscheidung.",
      m.plain
        ? PLAIN_METHOD.de.eal(m)
        : `Hagel-EAL = N × λ × Σ p·S. λ = Hagelschäden je Fahrzeug und Jahr: Wert der Postleitzahl aus der PLZ-Schadentabelle, sonst der Hagelzone. N = auf dem Gelände gezählte Fahrzeuge (Erkennungsmodell oder manuell geprüft); ohne Fahrzeugzahl gibt es keine Hagel-EAL. Die Summe umfasst ${m.withBasis} von ${m.analyzed} analysierten Standorten.`,
      m.plain
        ? PLAIN_METHOD.de.values(m)
        : `${m.calibration} Zonenwerte: λ Zone 1–6 = ${m.lambdas}; sie gelten, wo die PLZ-Schadentabelle keinen Wert hat oder der Zonenwert geändert wurde (λ je Standort steht in der Standorttabelle). Verwendet: p klein/mittel/groß = ${m.shares}; S = ${m.severities} €; mittlerer Schaden je beschädigtem Fahrzeug ${m.meanSeverity} €.`,
      m.plain
        ? PLAIN_METHOD.de.net(m)
        : `Netto-Sicht: je Ereignis zählt der Schaden abzüglich Selbstbehalt, höchstens bis zur Höchstentschädigung (netto = min(max(brutto − Selbstbehalt, 0), Höchstentschädigung)). Hagel-EAL netto ≈ λ × Σ p·min(max(N·S − Selbstbehalt, 0), Höchstentschädigung); eine Näherung, weil die EAL aus Jahresfrequenz × mittlerem Schaden je Klasse entsteht und keine Verteilung der Ereignisschäden kennt; Selbstbehalt und Höchstentschädigung gelten je Ereignis, nicht je Fahrzeug oder Jahr. Angenommen ist, dass ein Ereignis alle Fahrzeuge auf dem Gelände trifft. Schadenszenario = Exposure × ${m.scenarioPct}.`,
      `Hagelzonen: ${m.hailZones}.`,
      `Exposure = Fahrzeuge × Wert je Fahrzeug: Portfoliowert ${m.vehicleValue} €${m.ownValueSites > 0 ? ` (Standorte mit eigenem Wert: ${m.ownValueSites})` : ""}. ${m.estimatedShare} % des Exposures beruhen auf Schätzungen (Fahrzeugzahl aus der Betriebsfläche oder geschätzte Kreisgrenze) und sind mit „geschätzt“ markiert.`,
      `Kumulationen: Standorte, die über Nachbarn ≤ ${m.radiusKm} km verkettet sind (Single Linkage); eine Kumulation kann deutlich größer als ${m.radiusKm} km sein.`,
      `Abgelehnte Standorte (Prüfstatus „Ablehnen“, hier ${m.declined}) zählen in keiner Kumulation und in keiner Portfoliosumme; sie bleiben in der Standorttabelle.`,
      `Datenquellen: ${m.sources}.`,
      `Modellversion: ${m.modelVersions}. Modell der Fahrzeugerkennung: ${m.detectionModels}. App-Version: ${APP_VERSION}.`,
    ],
  },
  en: {
    intl: "en-GB",
    csvSeparator: ",",
    reportTitle: "Hail Risk Report",
    viewTitle: "Hail Risk View (read-only)",
    snapshot: "View at the time of export",
    footer: "Dealership Risk Mapping – static export, no live data.",
    clusterScenario: (pct: string) => `Loss scenario ${pct}`,
    /** Prefix of the net figure under a gross one. */
    net: "net",
    sourceNames: {
      postcode: `own postcode zoning model (as of ${HAIL_ZONE_MODEL.stateDate})`,
      provider: "hail data source",
      estimated: "estimated",
      alkis: "ALKIS cadastre",
      osm: "OpenStreetMap",
      overture: "Overture Maps",
      aerial: "aerial image (vehicle outline)",
      fused: "several sources",
      synthetic: "estimated boundary (circle)",
      manual: "drawn manually",
    } as Record<string, string>,
    portfolio: "Portfolio",
    created: "Created",
    locations: "Locations",
    totalExposure: "Total exposure",
    totalEal: "Hail EAL / year",
    elevated: (zone: number) => `In hail zone ≥ ${zone}`,
    clusters: "Accumulations",
    ealCoverage: (withBasis: number, analyzed: number) =>
      `from ${withBasis} of ${analyzed} sites with a vehicle count`,
    /** Second line of the hail zone heading in the PDF: the site's λ. */
    frequencyShort: "Frequency",
    preliminary: "Preliminary, analysis incomplete",
    preliminaryValue: (analyzed: number, total: number) =>
      `${analyzed} of ${total} sites analyzed`,
    preliminaryHint: "all totals are incomplete",
    sharedLots: (sites: number, vehicles: number) =>
      `${sites} locations share a lot, ${vehicles} vehicles counted twice`,
    assumedLots: (count: number) =>
      count === 1
        ? "1 site without a detected operating area (fallback circle only) not included"
        : `${count} sites without a detected operating area (fallback circle only) not included`,
    frequencySource: {
      hailModel: "Hail model (events at the lot)",
      postcode: "postcode loss table",
      zone: "hail zone value",
      provider: "hail data source",
    },
    estimatedShare: (share: number) => `${share}% estimated`,
    declinedNotCounted: (count: number) =>
      `of which ${count} declined, not in the sums`,
    noEal: "no vehicle count",
    yes: "yes",
    no: "no",
    dialog: {
      report: "Export Report",
      view: "Export Read-Only View",
      portfolioExport: "Export Portfolio",
      portfolioImport: "Import Portfolio",
      screenshot: "Save Map Screenshot",
      portfolioFilter: "Dealership Risk Portfolio",
      htmlFilter: "HTML File",
      pngFilter: "PNG Image",
    },
    vehicleSource: {
      manual: "manually reviewed",
      detected: "aerial detection",
      areaEstimate: "area estimate (not in EAL)",
      estimated: "estimated (legacy)",
      assetValue: "from asset value (legacy)",
      noImage: "not counted, image unavailable",
      none: "no vehicle count",
    } satisfies Record<VehicleProvenance, string>,
    // Machine-readable keys: the English CSV header stays stable for
    // scripts that read it.
    columns: {
      name: "name",
      address: "address",
      lat: "lat",
      lon: "lon",
      assetValue: "assetValue",
      machineVehicles: "machineVehicleCount",
      manualVehicles: "manualVehicleCount",
      vehicles: "vehicleCount",
      vehicleSource: "vehicleSource",
      hailZone: "hailZone",
      hailZoneSource: "hailZoneSource",
      exposure: "exposureEur",
      exposureEstimated: "exposureEstimated",
      eal: "eal",
      ealStatus: "ealStatus",
      ealLow: "ealLowStockRange",
      ealHigh: "ealHighStockRange",
      ealNet: "ealNet",
      scenarioGross: "scenarioLossEur",
      scenarioNet: "scenarioLossNetEur",
      boundarySource: "boundarySource",
      boundaryConfidence: "boundaryConfidence",
      confidence: "confidence",
      modelVersion: "modelVersion",
      imageDate: "imageDate",
      analysedAt: "analysedAt",
      boundaryReview: "boundaryReview",
      fallbackUsed: "fallbackUsed",
      insured: "insured",
      salesPartner: "salesPartner",
      subPortfolio: "subPortfolio",
      group: "group",
      contractId: "contractId",
      productLimit: "productLimitEur",
      deductible: "deductibleEur",
      clusterId: "clusterId",
      vehicleValue: "vehicleValueEur",
      vehicleValueSource: "vehicleValueSource",
      exposureSource: "exposureSource",
      deductibleText: "deductibleText",
      declaredVehicles: "declaredVehicles",
      parametersId: "parametersId",
      parametersCurrent: "parametersCurrent",
      detectionModel: "detectionModel",
      appVersion: "appVersion",
      hailFrequency: "hailFrequency",
      hailFrequencySource: "hailFrequencySource",
    },
    boundaryReview: {
      confirmed: "confirmed",
      open: "open",
      none: "",
    },
    ealStatus: {
      ok: "computed",
      noCount: "no vehicle count",
      pending: "not analyzed",
    },
    methodTitle: "Methodology, data sources and limitations",
    method: (m: MethodFacts) => [
      "Screening estimate in support of underwriting – not an underwriting, tariff, engineering, legal or insurance decision.",
      m.plain
        ? PLAIN_METHOD.en.eal(m)
        : `Hail EAL = N × λ × Σ p·S. λ = hail damages per vehicle and year: value of the postcode in the postcode loss table, otherwise of the hail zone. N = vehicles counted on the lot (detection model or manually reviewed); without a vehicle count there is no hail EAL. The total covers ${m.withBasis} of ${m.analyzed} analyzed sites.`,
      m.plain
        ? PLAIN_METHOD.en.values(m)
        : `${m.calibration} Zone values: λ zone 1–6 = ${m.lambdas}; they apply where the postcode loss table has no value or the zone value was changed (the λ of each site is in the site table). Used: p small/medium/large = ${m.shares}; S = ${m.severities} EUR; mean loss per damaged vehicle ${m.meanSeverity} EUR.`,
      m.plain
        ? PLAIN_METHOD.en.net(m)
        : `Net view: per event, the loss less the deductible, at most the maximum indemnity (net = min(max(gross − deductible, 0), maximum indemnity)). Net hail EAL ≈ λ × Σ p·min(max(N·S − deductible, 0), maximum indemnity); an approximation, because the EAL is an annual frequency × a mean loss per class and knows no distribution of event losses; deductible and maximum indemnity apply per event, not per vehicle or per year. An event is assumed to hit every vehicle on the lot. Loss scenario = exposure × ${m.scenarioPct}.`,
      `Hail zones: ${m.hailZones}.`,
      `Exposure = vehicles × value per vehicle: portfolio value ${m.vehicleValue} EUR${m.ownValueSites > 0 ? ` (sites with their own value: ${m.ownValueSites})` : ""}. ${m.estimatedShare}% of the exposure rests on estimates (vehicle count from the lot area or an estimated circular boundary) and is flagged "estimated".`,
      `Accumulations: sites chained via neighbours ≤ ${m.radiusKm} km (single linkage); an accumulation can be much larger than ${m.radiusKm} km.`,
      `Declined sites (review status "decline", here ${m.declined}) count in no accumulation and in no portfolio sum; they stay in the site table.`,
      `Data sources: ${m.sources}.`,
      `Model version: ${m.modelVersions}. Vehicle detection model: ${m.detectionModels}. App version: ${APP_VERSION}.`,
    ],
  },
  fr: {
    intl: "fr-FR",
    csvSeparator: ";",
    reportTitle: "Rapport de risque grêle",
    viewTitle: "Vue du risque grêle (lecture seule)",
    snapshot: "Vue au moment de l’export",
    footer:
      "Dealership Risk Mapping – export statique, pas de données en direct.",
    clusterScenario: (pct: string) => `Scénario de sinistre ${pct}`,
    /** Prefix of the net figure under a gross one. */
    net: "net",
    sourceNames: {
      postcode: `modèle de zonage propre par code postal (état ${HAIL_ZONE_MODEL.stateDate})`,
      provider: "source de données de grêle",
      estimated: "estimée",
      alkis: "cadastre ALKIS",
      osm: "OpenStreetMap",
      overture: "Overture Maps",
      aerial: "image aérienne (contour des véhicules)",
      fused: "plusieurs sources",
      synthetic: "limite estimée (cercle)",
      manual: "tracée manuellement",
    } as Record<string, string>,
    portfolio: "Portefeuille",
    created: "Créé le",
    locations: "Sites",
    totalExposure: "Exposition totale",
    totalEal: "EAL grêle / an",
    elevated: (zone: number) => `En zone de grêle ≥ ${zone}`,
    clusters: "Cumuls",
    ealCoverage: (withBasis: number, analyzed: number) =>
      `sur ${withBasis} des ${analyzed} sites avec nombre de véhicules`,
    /** Second line of the hail zone heading in the PDF: the site's λ. */
    frequencyShort: "Fréquence",
    preliminary: "Provisoire, analyse incomplète",
    preliminaryValue: (analyzed: number, total: number) =>
      `${analyzed} sites analysés sur ${total}`,
    preliminaryHint: "tous les totaux sont incomplets",
    sharedLots: (sites: number, vehicles: number) =>
      `${sites} sites partagent un terrain, ${vehicles} véhicules comptés deux fois`,
    assumedLots: (count: number) =>
      count === 1
        ? "1 site sans surface d’exploitation détectée (cercle de repli) non compris"
        : `${count} sites sans surface d’exploitation détectée (cercle de repli) non compris`,
    frequencySource: {
      hailModel: "Modèle grêle (événements sur le site)",
      postcode: "tableau de sinistres par code postal",
      zone: "valeur de la zone de grêle",
      provider: "source de données grêle",
    },
    estimatedShare: (share: number) => `dont ${share} % estimés`,
    declinedNotCounted: (count: number) =>
      count === 1
        ? "dont 1 refusé, hors des totaux"
        : `dont ${count} refusés, hors des totaux`,
    noEal: "aucun nombre de véhicules",
    yes: "oui",
    no: "non",
    dialog: {
      report: "Exporter le rapport",
      view: "Exporter la vue en lecture seule",
      portfolioExport: "Exporter le portefeuille",
      portfolioImport: "Importer un portefeuille",
      screenshot: "Enregistrer la capture de carte",
      portfolioFilter: "Portefeuille Dealership Risk",
      htmlFilter: "Fichier HTML",
      pngFilter: "Image PNG",
    },
    vehicleSource: {
      manual: "vérifié manuellement",
      detected: "détection aérienne",
      areaEstimate: "estimation surface (hors EAL)",
      estimated: "estimé (ancien)",
      assetValue: "d’après la valeur (ancien)",
      noImage: "non compté, image indisponible",
      none: "aucun nombre de véhicules",
    } satisfies Record<VehicleProvenance, string>,
    columns: {
      name: "Nom",
      address: "Adresse",
      lat: "Latitude",
      lon: "Longitude",
      assetValue: "Somme assurée (EUR)",
      machineVehicles: "Véhicules détection/estimation",
      manualVehicles: "Véhicules manuels",
      vehicles: "Véhicules utilisés",
      vehicleSource: "Source nombre de véhicules",
      hailZone: "Zone de grêle",
      hailZoneSource: "Source zone de grêle",
      exposure: "Exposition (EUR)",
      exposureEstimated: "Exposition estimée",
      eal: "EAL grêle (EUR/an)",
      ealStatus: "Statut EAL grêle",
      ealLow: "EAL fourchette basse (EUR)",
      ealHigh: "EAL fourchette haute (EUR)",
      ealNet: "EAL grêle nette (EUR/an)",
      scenarioGross: "Scénario de sinistre brut (EUR)",
      scenarioNet: "Scénario de sinistre net (EUR)",
      boundarySource: "Source surface d’exploitation",
      boundaryConfidence: "Confiance limite",
      confidence: "Confiance résultat",
      modelVersion: "Version du modèle",
      imageDate: "Date de l’image",
      analysedAt: "Date d’analyse",
      boundaryReview: "Contrôle de la limite",
      fallbackUsed: "Source de repli utilisée",
      insured: "Portefeuille existant",
      salesPartner: "Partenaire commercial",
      subPortfolio: "Sous-portefeuille",
      group: "Groupe",
      contractId: "Numéro de contrat / ID du site",
      productLimit: "Indemnité maximale (EUR)",
      deductible: "Franchise (EUR)",
      clusterId: "Cumul",
      vehicleValue: "Valeur par véhicule (EUR)",
      vehicleValueSource: "Origine valeur par véhicule",
      exposureSource: "Base de l’exposition",
      deductibleText: "Franchise selon le fichier (hors EAL nette)",
      declaredVehicles: "Véhicules déclarés",
      parametersId: "ID des paramètres",
      parametersCurrent: "Calculé avec les paramètres actuels",
      detectionModel: "Modèle de détection des véhicules",
      appVersion: "Version de l’application",
      hailFrequency: "λ (dommages de grêle par véhicule et par an)",
      hailFrequencySource: "Source λ",
    },
    boundaryReview: {
      confirmed: "confirmée",
      open: "à contrôler",
      none: "",
    },
    ealStatus: {
      ok: "calculée",
      noCount: "aucun nombre de véhicules",
      pending: "non analysé",
    },
    methodTitle: "Méthodologie, sources et limites",
    method: (m: MethodFacts) => [
      "Estimation de criblage à l’appui de la souscription – pas une décision de souscription, tarifaire, technique, juridique ou d’assurance.",
      m.plain
        ? PLAIN_METHOD.fr.eal(m)
        : `EAL grêle = N × λ × Σ p·S. λ = dommages de grêle par véhicule et par an : valeur du code postal dans le tableau de sinistres, sinon de la zone de grêle. N = véhicules comptés sur le site (modèle de détection ou vérification manuelle) ; sans nombre de véhicules, pas d’EAL grêle. Le total couvre ${m.withBasis} des ${m.analyzed} sites analysés.`,
      m.plain
        ? PLAIN_METHOD.fr.values(m)
        : `${m.calibration} Valeurs de zone : λ zone 1–6 = ${m.lambdas} ; elles s’appliquent là où le tableau de sinistres n’a pas de valeur ou si la valeur de zone a été modifiée (le λ de chaque site figure dans le tableau des sites). Utilisé : p petit/moyen/grand = ${m.shares} ; S = ${m.severities} EUR ; dommage moyen par véhicule endommagé ${m.meanSeverity} EUR.`,
      m.plain
        ? PLAIN_METHOD.fr.net(m)
        : `Vue nette : par événement, le sinistre moins la franchise, au plus l’indemnité maximale (net = min(max(brut − franchise, 0), indemnité maximale)). EAL grêle nette ≈ λ × Σ p·min(max(N·S − franchise, 0), indemnité maximale) ; une approximation, car l’EAL est une fréquence annuelle × un dommage moyen par classe et ne connaît pas la distribution des sinistres par événement ; franchise et indemnité maximale s’appliquent par événement, non par véhicule ni par an. On suppose qu’un épisode touche tous les véhicules du site. Scénario de sinistre = exposition × ${m.scenarioPct}.`,
      `Zones de grêle : ${m.hailZones}.`,
      `Exposition = véhicules × valeur par véhicule : valeur du portefeuille ${m.vehicleValue} EUR${m.ownValueSites > 0 ? ` (sites avec une valeur propre : ${m.ownValueSites})` : ""}. ${m.estimatedShare} % de l’exposition reposent sur des estimations (nombre de véhicules d’après la surface ou limite circulaire estimée) et sont marqués « estimé ».`,
      `Cumuls : sites chaînés par voisins ≤ ${m.radiusKm} km (single linkage) ; un cumul peut dépasser largement ${m.radiusKm} km.`,
      `Les sites refusés (statut d’examen « refuser », ici ${m.declined}) ne comptent dans aucun cumul ni aucun total du portefeuille ; ils restent dans le tableau des sites.`,
      `Sources de données : ${m.sources}.`,
      `Version du modèle : ${m.modelVersions}. Modèle de détection des véhicules : ${m.detectionModels}. Version de l’application : ${APP_VERSION}.`,
    ],
  },
} as const;

export type ExportLabels = (typeof LABELS)[ExportLocale];

/**
 * Column headings for people (PDF, HTML, Excel). The English CSV keeps its
 * machine-readable keys for scripts; everywhere else English gets words.
 */
const EN_HEADINGS: Record<keyof (typeof LABELS)["en"]["columns"], string> = {
  name: "Name",
  address: "Address",
  lat: "Latitude",
  lon: "Longitude",
  assetValue: "Sum insured (EUR)",
  machineVehicles: "Vehicles detected",
  manualVehicles: "Vehicles reviewed",
  vehicles: "Vehicles",
  vehicleSource: "Vehicle source",
  hailZone: "Hail zone",
  hailZoneSource: "Hail zone source",
  exposure: "Exposure (EUR)",
  exposureEstimated: "Exposure estimated",
  eal: "Hail EAL (EUR/year)",
  ealStatus: "Hail EAL status",
  ealLow: "EAL range low (EUR)",
  ealHigh: "EAL range high (EUR)",
  ealNet: "Net hail EAL (EUR/year)",
  scenarioGross: "Loss scenario gross (EUR)",
  scenarioNet: "Loss scenario net (EUR)",
  boundarySource: "Boundary source",
  boundaryConfidence: "Boundary confidence",
  confidence: "Result confidence",
  modelVersion: "Model version",
  imageDate: "Image date",
  analysedAt: "Analyzed on",
  boundaryReview: "Boundary review",
  fallbackUsed: "Fallback source used",
  insured: "Existing business",
  salesPartner: "Sales partner",
  subPortfolio: "Sub-portfolio",
  group: "Group",
  contractId: "Contract number / site ID",
  productLimit: "Maximum indemnity (EUR)",
  deductible: "Deductible (EUR)",
  clusterId: "Accumulation",
  vehicleValue: "Value per vehicle (EUR)",
  vehicleValueSource: "Value per vehicle source",
  exposureSource: "Exposure basis",
  deductibleText: "Deductible as stated (not in net EAL)",
  declaredVehicles: "Vehicles reported",
  parametersId: "Parameter ID",
  parametersCurrent: "Computed with current parameters",
  detectionModel: "Vehicle detection model",
  appVersion: "App version",
  hailFrequency: "λ (hail damages per vehicle and year)",
  hailFrequencySource: "λ source",
};

export function exportLabels(locale: ExportLocale = "en"): ExportLabels & {
  headings: ExportLabels["columns"];
} {
  const labels = LABELS[locale];
  return {
    ...labels,
    headings: (locale === "en"
      ? EN_HEADINGS
      : labels.columns) as ExportLabels["columns"],
  };
}

/** A source code ("postcode", "osm") in words; unknown codes stay. */
export function sourceName(
  locale: ExportLocale,
  code: string | null | undefined,
): string {
  if (!code) return "";
  return LABELS[locale].sourceNames[code] ?? code;
}

export interface MethodFacts {
  /** Formula lines in words, for the PDF (its fonts have no λ, Σ, ≈). */
  plain: boolean;
  withBasis: number;
  analyzed: number;
  lambdas: string;
  shares: string;
  severities: string;
  meanSeverity: string;
  /** The portfolio's value per vehicle (EUR), formatted. */
  vehicleValue: string;
  /** Sites priced with their own value per vehicle. */
  ownValueSites: number;
  estimatedShare: number;
  radiusKm: number;
  /** Declined sites: left out of accumulations and portfolio sums. */
  declined: number;
  sources: string;
  modelVersions: string;
  /** The models that counted the vehicles. */
  detectionModels: string;
  /** The calibration status of λ, p and S as one sentence. */
  calibration: string;
  /** Damage fraction of the loss scenario, formatted ("15 %"). */
  scenarioPct: string;
  /** What the postcode hail zones are. */
  hailZones: string;
}

/** Blocks of λ, p and S still at the default, in words (PDF fonts lack λ). */
const DEFAULT_PART_TEXT: Record<
  ExportLocale,
  { frequency: (zones: string) => string; shares: string; severities: string }
> = {
  de: {
    frequency: (zones) => (zones ? `Häufigkeit Zone ${zones}` : "Häufigkeit"),
    shares: "Anteile",
    severities: "Schadenhöhen",
  },
  en: {
    frequency: (zones) => (zones ? `frequency zone ${zones}` : "frequency"),
    shares: "shares",
    severities: "loss amounts",
  },
  fr: {
    frequency: (zones) => (zones ? `fréquence zone ${zones}` : "fréquence"),
    shares: "parts",
    severities: "montants de dommage",
  },
};

const DEFAULTS_SENTENCE: Record<ExportLocale, (parts: string) => string> = {
  de: (parts) =>
    ` Darunter unveränderte Standardwerte aus der PLZ-Schadentabelle ohne dokumentierte Datenquelle: ${parts}.`,
  en: (parts) =>
    ` Among them unchanged default values from the postcode loss table without a documented data source: ${parts}.`,
  fr: (parts) =>
    ` Dont des valeurs par défaut inchangées du tableau de sinistres par code postal, sans source de données documentée : ${parts}.`,
};

/** "Häufigkeit Zone 1, 2, 4–6, Anteile"; "" when nothing is a default. */
export function hailDefaultsText(
  defaults: HailCalibration["defaults"],
  locale: ExportLocale,
): string {
  const T = DEFAULT_PART_TEXT[locale];
  return [
    defaults.zones.length > 0 ? T.frequency(zoneRanges(defaults.zones)) : "",
    defaults.shares ? T.shares : "",
    defaults.severities ? T.severities : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * The calibration status of λ, p and S, as printed in every export.
 * `defaults` names the blocks that still are shipped defaults: a report must
 * not call the whole set calibrated because one zone was changed.
 */
function calibrationSentence(
  locale: ExportLocale,
  status: HailCalibration["status"],
  documented: string,
  defaults = "",
): string {
  return `${CALIBRATION_TEXT[locale](status, documented)}${
    defaults ? DEFAULTS_SENTENCE[locale](defaults) : ""
  }`;
}

const CALIBRATION_TEXT: Record<
  ExportLocale,
  (status: HailCalibration["status"], documented: string) => string
> = {
  de: (status, documented) =>
    status === "placeholder"
      ? "λ, p und S sind Standardwerte aus einer PLZ-Schadentabelle (Preisstand 2025), deren Datenquelle nicht dokumentiert ist – nicht als kalibriert bestätigt."
      : status === "own"
        ? `λ, p und S sind eigene Werte, nicht an Schadendaten kalibriert${documented ? ` (${documented})` : ""}.`
        : `λ, p und S sind als kalibriert markiert (${documented || "Quelle nicht angegeben"}).`,
  en: (status, documented) =>
    status === "placeholder"
      ? "λ, p and S are default values from a postcode loss table (price level 2025) whose data source is not documented – not confirmed as calibrated."
      : status === "own"
        ? `λ, p and S are own values, not calibrated against loss data${documented ? ` (${documented})` : ""}.`
        : `λ, p and S are marked as calibrated (${documented || "source not stated"}).`,
  fr: (status, documented) =>
    status === "placeholder"
      ? "λ, p et S sont les valeurs par défaut d’un tableau de sinistres par code postal (niveau de prix 2025) dont la source de données n’est pas documentée – non confirmées comme calibrées."
      : status === "own"
        ? `λ, p et S sont des valeurs propres, non calibrées sur des données de sinistres${documented ? ` (${documented})` : ""}.`
        : `λ, p et S sont marqués comme calibrés (${documented || "source non indiquée"}).`,
};

/** The postcode hail zones in one line: what the table is and is not. */
const HAIL_ZONE_TEXT: Record<ExportLocale, string> = {
  de: `eigenes PLZ-Zonierungsmodell, Stand ${HAIL_ZONE_MODEL.stateDate} (${HAIL_ZONE_MODEL.postcodes.toLocaleString("de-DE")} PLZ) – keine GDV- oder Tarifzone; beschreibt die regionale Gefährdung, nicht den einzelnen Standort`,
  en: `own postcode zoning model, as of ${HAIL_ZONE_MODEL.stateDate} (${HAIL_ZONE_MODEL.postcodes.toLocaleString("en-GB")} postcodes) – not a GDV or tariff zone; describes regional hazard, not the individual site`,
  fr: `modèle de zonage propre par code postal, état ${HAIL_ZONE_MODEL.stateDate} (${HAIL_ZONE_MODEL.postcodes.toLocaleString("fr-FR")} codes postaux) – ni zone GDV ni zone tarifaire ; décrit l’aléa régional, pas le site individuel`,
};

/** The calibration status sentence of a parameter set, in the locale. */
export function calibrationText(
  parameters: RiskParameters,
  locale: ExportLocale,
): string {
  const calibration = hailCalibration(parameters);
  const documented = [calibration.source, calibration.date]
    .filter(Boolean)
    .join(", ");
  return calibrationSentence(
    locale,
    calibration.status,
    localizeIsoDates(documented, locale),
    hailDefaultsText(calibration.defaults, locale),
  );
}

/**
 * λ, p and S of the sites scored with the installed hail model: the
 * parameters printed after it do not apply to them. Without Greek letters,
 * so the PDF prints it as it is.
 */
const HAIL_MODEL_TEXT: Record<
  ExportLocale,
  {
    site: (version: string) => string;
    portfolio: (sites: number, analyzed: number, versions: string) => string;
    /** Added for a model with a scatter of the loss. */
    scatter: string;
    others: string;
  }
> = {
  de: {
    site: (v) =>
      `Häufigkeit, Klassenanteile und Schadenhöhen stammen aus dem installierten Hagelmodell (${v}): Hagelereignisse am Standort pro Jahr und mittlerer Schaden je Fahrzeug auf dem Gelände.`,
    portfolio: (n, of, v) =>
      `Für ${n} von ${of} analysierten Standorten stammen Häufigkeit, Klassenanteile und Schadenhöhen aus dem installierten Hagelmodell (${v}): Hagelereignisse am Standort pro Jahr und mittlerer Schaden je Fahrzeug auf dem Gelände.`,
    scatter:
      "Das Modell kennt die Streuung der Schäden je Ereignis. Der Schaden je Ereignis ist auf die Höchstentschädigung begrenzt, ohne Angabe auf den üblichen Wert des Modells; die Netto-EAL ist der Mittelwert über die Streuung nach Selbstbehalt und Höchstentschädigung.",
    others: "Für alle übrigen Standorte gilt:",
  },
  en: {
    site: (v) =>
      `Frequency, class shares and loss amounts come from the installed hail model (${v}): hail events at the lot per year and the average loss per vehicle on it.`,
    portfolio: (n, of, v) =>
      `For ${n} of ${of} analysed sites, frequency, class shares and loss amounts come from the installed hail model (${v}): hail events at the lot per year and the average loss per vehicle on it.`,
    scatter:
      "The model knows how the losses per event scatter. The loss per event is limited to the maximum indemnity, or to the usual value of the model where none is entered; the net EAL is the mean over this scatter after deductible and maximum indemnity.",
    others: "For all other sites:",
  },
  fr: {
    site: (v) =>
      `La fréquence, les parts de classes et les dommages proviennent du modèle grêle installé (${v}) : événements de grêle sur le site par an et dommage moyen par véhicule du parc.`,
    portfolio: (n, of, v) =>
      `Pour ${n} des ${of} sites analysés, la fréquence, les parts de classes et les dommages proviennent du modèle grêle installé (${v}) : événements de grêle sur le site par an et dommage moyen par véhicule du parc.`,
    scatter:
      "Le modèle connaît la dispersion des sinistres par événement. Le sinistre par événement est limité à l’indemnité maximale, ou à la valeur habituelle du modèle si aucune n’est saisie ; l’EAL nette est la moyenne sur cette dispersion après franchise et indemnité maximale.",
    others: "Pour tous les autres sites :",
  },
};

/** The sentence above for a portfolio; empty when no site used the model. */
function hailModelSentence(
  counted: readonly AnalyzedDealership[],
  analyzed: number,
  locale: ExportLocale,
): string {
  const details = counted.flatMap((d) => {
    const detail = d.risk?.ealBreakdown?.hailDetail;
    return detail?.frequencySource === "hailModel" ? [detail] : [];
  });
  if (details.length === 0) return "";
  const T = HAIL_MODEL_TEXT[locale];
  const versions = new Set(details.map((d) => d.hailModelVersion ?? "–"));
  return [
    T.portfolio(details.length, analyzed, [...versions].sort().join(", ")),
    ...(details.some((d) => d.hailModel?.terms) ? [T.scatter] : []),
    T.others,
    "",
  ].join(" ");
}

/** The figures quoted in the methodology block, from the session itself. */
export function methodFacts(
  session: Session,
  parameters: RiskParameters,
  locale: ExportLocale,
  plain = false,
): MethodFacts {
  const intl = LABELS[locale].intl;
  const n = (v: number, digits = 3): string =>
    v.toLocaleString(intl, { maximumFractionDigits: digits });
  // The sums quoted here cover the sites that are not declined.
  const counted = withoutDeclined(session.dealerships);
  const coverage = ealCoverage(counted);
  const sources = new Set<string>();
  const versions = new Set<string>();
  const detectors = new Set<string>();
  for (const d of session.dealerships) {
    for (const e of d.risk?.evidence ?? [])
      sources.add(provenanceText(e.source, locale));
    if (d.risk?.modelVersion) versions.add(d.risk.modelVersion);
    const detector = countingModel(d.detection);
    if (detector) detectors.add(detector);
  }
  const calibration = calibrationText(parameters, locale);
  return {
    plain,
    withBasis: coverage.withBasis,
    analyzed: coverage.analyzed,
    lambdas: ([1, 2, 3, 4, 5, 6] as const)
      .map((z) => n(parameters[`hailFrequencyZone${z}`], 5))
      .join(" / "),
    shares: [
      parameters.hailShareSmall,
      parameters.hailShareMedium,
      parameters.hailShareLarge,
    ]
      // Enough digits to recalculate the EAL (the defaults have five).
      .map((v) => n(v, 5))
      .join(" / "),
    severities: [
      parameters.hailSeveritySmallEur,
      parameters.hailSeverityMediumEur,
      parameters.hailSeverityLargeEur,
    ]
      .map((v) => n(v, 0))
      .join(" / "),
    meanSeverity: n(meanHailSeverityEur(parameters), 0),
    vehicleValue: n(parameters.vehicleValueCarEur, 0),
    ownValueSites: session.dealerships.filter(
      (d) => d.vehicleValueEur != null && d.vehicleValueEur > 0,
    ).length,
    estimatedShare: Math.round(estimatedExposure(counted).share * 100),
    radiusKm: parameters.accumulationRadiusKm,
    declined: session.dealerships.length - counted.length,
    sources: sources.size ? [...sources].sort().join("; ") : "–",
    modelVersions: versions.size
      ? [...versions].sort().join(", ")
      : RISK_MODEL_VERSION,
    detectionModels: detectors.size ? [...detectors].sort().join(", ") : "–",
    calibration: `${hailModelSentence(counted, coverage.analyzed, locale)}${
      plain ? plainCalibration(calibration, locale) : calibration
    }`,
    scenarioPct: parameters.scenarioDamageMedium.toLocaleString(intl, {
      style: "percent",
      maximumFractionDigits: 1,
    }),
    hailZones: HAIL_ZONE_TEXT[locale],
  };
}

/**
 * The calibration status a site was scored with, read from its stored
 * limitations (main/services/analysis/risk/evidence.ts writes one per result), in
 * the locale; null for a result without such a line. For the site report,
 * which has the site but not the parameters.
 */
export function siteCalibrationText(
  d: AnalyzedDealership,
  locale: ExportLocale,
): string | null {
  const detail = d.risk?.ealBreakdown?.hailDetail;
  if (detail?.frequencySource === "hailModel")
    return [
      HAIL_MODEL_TEXT[locale].site(detail.hailModelVersion ?? "–"),
      ...(detail.hailModel?.terms ? [HAIL_MODEL_TEXT[locale].scatter] : []),
    ].join(" ");
  const T = DEFAULT_PART_TEXT[locale];
  const stored = d.risk?.limitations ?? [];
  const defaults = [
    stored.includes(FREQUENCY_DEFAULT_LINE) ? T.frequency("") : "",
    stored.includes(SHARES_DEFAULT_LINE) ? T.shares : "",
    stored.includes(SEVERITIES_DEFAULT_LINE) ? T.severities : "",
  ]
    .filter(Boolean)
    .join(", ");
  for (const line of stored) {
    if (line.startsWith(LEGACY_PLACEHOLDER_LINE))
      return LEGACY_PLACEHOLDER_TEXT[locale];
    if (line.startsWith(PLACEHOLDER_LINE))
      return CALIBRATION_TEXT[locale]("placeholder", "");
    const own = OWN_LINE.exec(line);
    if (own)
      return calibrationSentence(
        locale,
        "own",
        localizeIsoDates(own[1] ?? "", locale),
        defaults,
      );
    if (line.startsWith(CALIBRATED_PREFIX)) {
      const documented = line.slice(CALIBRATED_PREFIX.length);
      return calibrationSentence(
        locale,
        "calibrated",
        documented === "source not stated"
          ? ""
          : localizeIsoDates(documented, locale),
        defaults,
      );
    }
  }
  return null;
}

// The limitation texts of main/services/analysis/risk/evidence.ts (English, stored).
const PLACEHOLDER_LINE =
  "Hail EAL frequency and severity are default values from a postcode loss table";
/** Results stored before screening-0.6.0, scored with guessed values. */
const LEGACY_PLACEHOLDER_LINE =
  "Hail EAL frequency and severity parameters are uncalibrated placeholders";
const LEGACY_PLACEHOLDER_TEXT: Record<ExportLocale, string> = {
  de: "λ, p und S sind Platzhalterwerte eines älteren Modellstands – bitte neu berechnen.",
  en: "λ, p and S are placeholder values of an older model version – please recalculate.",
  fr: "λ, p et S sont des valeurs provisoires d’une ancienne version du modèle – veuillez recalculer.",
};
const OWN_LINE =
  /^Hail EAL frequency and severity parameters are own values, not calibrated against loss data(?: \((.+)\))?$/;
const CALIBRATED_PREFIX = "Hail EAL parameters calibrated: ";
const FREQUENCY_DEFAULT_LINE =
  "The hail frequency of this site is an unchanged default value whose data source is not documented";
const SHARES_DEFAULT_LINE =
  "The shares of the hail damage classes are unchanged default values whose data source is not documented";
const SEVERITIES_DEFAULT_LINE =
  "The hail loss amounts are unchanged default values whose data source is not documented";

/**
 * Net figures of a site for the export columns: the hail EAL net of the
 * deductible and maximum indemnity (null without an EAL basis) and the
 * medium loss scenario gross and net (`siteNetHail`).
 */
export function siteNetCells(
  d: AnalyzedDealership,
  parameters: RiskParameters,
): { ealNet: number | null; scenarioGross: number; scenarioNet: number } {
  const net = siteNetHail(d, parameters);
  return {
    ealNet:
      net.ealNetEur == null || !hasEalBasis(d)
        ? null
        : Math.round(net.ealNetEur),
    scenarioGross: net.midEventGrossEur,
    scenarioNet: net.midEventNetEur,
  };
}

/** Per-site provenance shared by every export format. */
export interface SiteProvenance {
  vehicleSource: VehicleProvenance;
  exposureEstimated: boolean;
  ealStatus: "ok" | "noCount" | "pending";
  boundarySource?: string;
  boundaryConfidence?: number;
  confidence?: number;
  modelVersion?: string;
  /** Capture date of the image the vehicles were counted on (ISO date). */
  imageDate?: string;
  /**
   * When the site was analysed (ISO date): the vehicle count's run, or the
   * last analysis in the history. A rescore after a contract edit does not
   * move it (see `analysisDate`).
   */
  analysedAt?: string;
  /** Boundary review: confirmed by a person, still open, or not needed. */
  boundaryReview: "confirmed" | "open" | "none";
  /** Whether any source of the result used a fallback. */
  fallbackUsed: boolean;
}

/**
 * The date of the site's analysis (lot and vehicle count), ISO date. The
 * risk's `computedAt` moves with every rescore, a contract edit included,
 * so it is only the fallback for sites without a dated count or analysis.
 */
export function analysisDate(d: AnalyzedDealership): string | undefined {
  const lastAnalysis = (d.history ?? [])
    .filter((change) => change.kind === "analyzed")
    .at(-1)?.at;
  const counted = d.detection?.evidence?.retrievedAt;
  const latest = [lastAnalysis, counted]
    .filter((at): at is string => Boolean(at))
    .sort()
    .at(-1);
  const at = latest ?? d.risk?.computedAt;
  return at ? localIsoDate(at) : undefined;
}

export function siteProvenance(d: AnalyzedDealership): SiteProvenance {
  return {
    vehicleSource: vehicleProvenance(d),
    // A declared sum insured is the client's figure, not an estimate.
    exposureEstimated:
      estimateReasons(d).length > 0 &&
      exposureSource(d.detection, d.assetValue) !== "declared",
    ealStatus: !d.risk ? "pending" : hasEalBasis(d) ? "ok" : "noCount",
    boundarySource: d.boundary?.source,
    boundaryConfidence: d.boundary?.confidence,
    confidence: d.risk?.confidence,
    modelVersion: d.risk?.modelVersion,
    imageDate: isImageMissing(d.detection)
      ? undefined
      : (d.detection?.imagery?.chosen.capturedAt?.slice(0, 10) ?? undefined),
    analysedAt: analysisDate(d),
    boundaryReview: d.boundary?.confirmedAt
      ? "confirmed"
      : d.boundary?.reviewRequired
        ? "open"
        : "none",
    fallbackUsed: (d.risk?.evidence ?? []).some((e) => e.fallbackUsed),
  };
}

// --- Site questions --------------------------------------------------------

const SITE_COLUMN_KEYS = [
  "hailProtection",
  "siteHailNet",
  "siteCanopy",
  "siteParkingStructure",
  "siteOpenAirShare",
  "siteBoundaryFits",
  "siteConstruction",
  "siteDealershipVisible",
  "siteAnswerSources",
] as const;

const SITE_LABELS: Record<
  ExportLocale,
  {
    columns: string[];
    values: Record<string, string>;
    protection: Record<ProtectionState, string>;
    sources: Record<AnswerSource, string>;
  }
> = {
  de: {
    columns: [
      "Hagelschutz",
      "Hagelnetz",
      "Überdachung",
      "Parkhaus/Parkdeck",
      "Fahrzeuge im Freien",
      "Grenze passt",
      "Baustelle",
      "Autohaus erkennbar",
      "Quelle Standort-Fragen",
    ],
    values: {
      yes: "ja",
      no: "nein",
      unclear: "unklar",
      few: "wenige",
      aboutHalf: "etwa die Hälfte",
      most: "die meisten",
      unanswered: "",
    },
    protection: {
      seen: "erkennbar",
      notSeen: "nicht erkennbar",
      unclear: "unklar",
      unanswered: "",
    },
    sources: {
      underwriter: "Underwriter",
      dealer: "Händler",
      import: "Importdatei",
      model: "Bildmodell",
    },
  },
  en: {
    columns: [
      "Hail protection",
      "Hail nets",
      "Canopies",
      "Parking deck",
      "Vehicles in the open",
      "Boundary fits",
      "Construction",
      "Dealership visible",
      "Site answers by",
    ],
    values: {
      yes: "yes",
      no: "no",
      unclear: "unclear",
      few: "few",
      aboutHalf: "about half",
      most: "most",
      unanswered: "",
    },
    protection: {
      seen: "seen",
      notSeen: "not seen",
      unclear: "unclear",
      unanswered: "",
    },
    sources: {
      underwriter: "underwriter",
      dealer: "dealer",
      import: "import file",
      model: "image model",
    },
  },
  fr: {
    columns: [
      "Protection grêle",
      "Filets anti-grêle",
      "Auvents",
      "Parking à étages",
      "Véhicules à découvert",
      "Limite plausible",
      "Chantier",
      "Concession visible",
      "Réponses de",
    ],
    values: {
      yes: "oui",
      no: "non",
      unclear: "incertain",
      few: "peu",
      aboutHalf: "environ la moitié",
      most: "la plupart",
      unanswered: "",
    },
    protection: {
      seen: "visible",
      notSeen: "non visible",
      unclear: "incertain",
      unanswered: "",
    },
    sources: {
      underwriter: "souscripteur",
      dealer: "concessionnaire",
      import: "fichier importé",
      model: "modèle d'image",
    },
  },
};

/**
 * Headings of the site-question columns. The English CSV keeps machine
 * keys for scripts, as its other columns do.
 */
export function siteAnswerHeadings(
  locale: ExportLocale,
  machine: boolean,
): string[] {
  return machine && locale === "en"
    ? [...SITE_COLUMN_KEYS]
    : SITE_LABELS[locale].columns;
}

/**
 * The answers shown in the app (underwriter before dealer before the image
 * model), one cell per question, plus hail protection in one word and who
 * gave the answers. Empty cells for questions nobody answered.
 */
export function siteAnswerCells(
  d: Pick<AnalyzedDealership, "siteAnswers">,
  locale: ExportLocale,
  machine: boolean,
  thresholds?: ThresholdTable,
): string[] {
  const raw = machine && locale === "en";
  const labels = SITE_LABELS[locale];
  const resolved = resolveAll(d.siteAnswers, thresholds);
  const protection = protectionState(d.siteAnswers, thresholds);
  const sources = [
    ...new Set(resolved.flatMap((r) => (r.answer ? [r.answer.source] : []))),
  ];
  return [
    raw
      ? protection === "unanswered"
        ? ""
        : protection
      : labels.protection[protection],
    ...resolved.map((r) =>
      raw
        ? r.value === "unanswered"
          ? ""
          : r.value
        : (labels.values[r.value] ?? r.value),
    ),
    sources.map((s) => (raw ? s : labels.sources[s])).join(raw ? " " : ", "),
  ];
}

/** A `siteAnswerChanged` history entry in words. */
export function siteAnswerText(
  locale: ExportLocale,
  change: DealershipChange,
): { question: string; before: string; after: string; by: string } {
  const labels = SITE_LABELS[locale];
  const index = (SITE_QUESTION_IDS as readonly string[]).indexOf(
    change.value ?? "",
  );
  const answer = (value: DealershipChange["before"]): string =>
    value == null ? "" : (labels.values[String(value)] ?? String(value));
  return {
    // The first column is the hail protection, then one per question.
    question: (index >= 0 && labels.columns[index + 1]) || (change.value ?? ""),
    before: answer(change.before),
    after: answer(change.after),
    by: change.answerSource ? labels.sources[change.answerSource] : "",
  };
}
