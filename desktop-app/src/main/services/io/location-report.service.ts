import { countingModel } from "@shared/model-release";
import { dialog } from "electron";
import { writeFile } from "fs/promises";
import { join } from "path";
import { withPdfSafeText } from "./pdf-text";
import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import sharp from "sharp";
import type {
  AnalyzedDealership,
  HailHistory,
  RiskEvidence,
  RiskParameters,
} from "@shared/types";
import { outerRings } from "@shared/boundary-geometry-utils";
import { version as APP_VERSION } from "../../../../package.json";
import { RISK_MODEL_VERSION, DETECTION_ZOOM } from "@shared/constants";
import {
  countedVehicles,
  dealershipHailZone,
  detectionEvidence,
  isCountUnavailable,
} from "@shared/risk-math";
import type { ThresholdTable } from "@shared/site-questions";
import { defaultHailStation } from "@shared/hail-history-station";
import { getHailHistory } from "../hail/hail-history/hail-history.service";
import {
  aerialImageForBbox,
  type AerialCapture,
} from "../imagery/tiles.service";
import {
  siteCalibrationText,
  siteNetCells,
  siteProvenance,
  sourceName,
} from "./export-content";
import {
  computedWithCurrent,
  contractLabels,
  deductibleText,
  netEalHint,
  noEalText,
  protectionText,
  siteExposureSource,
  vehicleValue,
  hasProtection,
} from "./contract-content";
import { reportDate, reportDateTime } from "./report-format";
import { plainCalibration } from "./pdf-method";
import {
  siteLimitations,
  evidenceText,
  limitationText,
  provenanceText,
} from "@shared/provenance-text";
import type { ExportedSeries } from "@shared/stock-series";
import { reportCommentary } from "@shared/report-commentary";
import { historyCells, workflowLabels } from "./workflow-export-labels";

/**
 * One-page PDF for a single location — what goes to a colleague or broker:
 * aerial image with the lot boundary, the key figures, how the hail EAL was
 * derived, the observed hail history, open review points and the data
 * basis with its limitations. Underwriting notes, the reasons of the
 * review decision and the change history go in only when the user opts in
 * (`includeNotes`); the review status itself is always printed.
 */

export type ReportLocale = "de" | "en" | "fr";

const LABELS = {
  de: {
    title: "Standortbericht",
    created: "Erstellt",
    model: "Modell",
    imageCaption: "Luftbild",
    captured: "Aufnahme",
    noImage: "Kein Luftbild verfügbar",
    keyFigures: "Kennzahlen",
    hailZone: "Hagelzone",
    zoneEstimated: "geschätzt",
    hailEal: "Hagel-EAL (erwarteter Jahresschaden)",
    noVehicleCount: "keine Fahrzeugzahl",
    vehicles: "Fahrzeuge",
    detectionModel: "Erkennungsmodell",
    vehiclesManual: "manuell gezählt",
    vehiclesDetected: "erkannt",
    vehiclesEstimated: "geschätzt",
    exposure: "Exposure (Fahrzeugwert)",
    area: "Betriebsfläche (geschätzt)",
    boundary: "Grenze der Betriebsfläche",
    confidence: "Konfidenz",
    boundaryReview: "Prüfung empfohlen",
    boundaryConfirmed: "bestätigt",
    boundaryAutomatic: "automatisch ermittelt, nicht geprüft",
    manual: "manuell gezeichnet",
    boundarySources: {
      alkis: "ALKIS-Kataster",
      osm: "OpenStreetMap",
      overture: "Overture Maps",
      aerial: "Luftbild (Fahrzeug-Umriss)",
      fused: "mehrere Quellen zusammengeführt",
      synthetic: "geschätzte Grenze (Kreis)",
    } as Record<string, string>,
    business: "Geschäftsart",
    existing: "Bestandsgeschäft",
    fresh: "Neugeschäft",
    productLimit: "Höchstentschädigung",
    deductible: "Selbstbehalt",
    derivation: "Herleitung der Hagel-EAL",
    formula: (v: string, f: string, s: string, e: string) =>
      `${v} Fahrzeuge × ${f} Hagelschäden je Fahrzeug und Jahr × ${s} Schaden je Fahrzeug = ${e} pro Jahr`,
    formulaModel: (v: string, f: string, s: string, e: string) =>
      `${v} Fahrzeuge × ${f} Hagelereignisse am Standort pro Jahr × ${s} mittlerer Schaden je Fahrzeug = ${e} pro Jahr`,
    placeholder: "Die Frequenz- und Schadenparameter sind nicht kalibriert.",
    stockRange: (n: number, lo: string, hi: string, el: string, eh: string) =>
      `Bestand auf ${n} archivierten Luftbildern: ${lo}–${hi} Fahrzeuge, Hagel-EAL ${el} bis ${eh} pro Jahr`,
    hailHistory: "Hagelhistorie (DWD-Stationen)",
    hailHistoryLine: (d: string, n: string, km: string, a: number, b: number) =>
      `Ø ${d} Hageltage pro Jahr an Station ${n} (${km} km, ${a}-${b})`,
    hailHistoryRecent: "Zuletzt",
    hailHistoryNone: "Keine DWD-Station mit Hagelbeobachtungen im Umkreis.",
    hailHistoryFailed: "Hagelhistorie konnte nicht geladen werden.",
    hailHistoryNote:
      "Datenbasis: Deutscher Wetterdienst. Punktbeobachtungen, kein Ereigniskatalog; fließt nicht in die EAL ein.",
    series: "Fahrzeugbestand auf historischen Landesluftbildern",
    seriesHead: [
      "Befliegung",
      "Bild",
      "Auflösung",
      "Klasse",
      "Fahrzeuge",
      "Spanne",
    ],
    seriesClass: {
      comparable: "vergleichbar",
      coarse: "grob",
      display: "nur gezeigt",
    } as Record<string, string>,
    seriesByHand: "von Hand",
    seriesExcluded: "ausgeschlossen",
    seriesFigures: (
      typ: string,
      n: number,
      hi: string,
      date: string,
      peak: string,
      grade: string,
    ) =>
      `Typischer Bestand ${typ} Fahrzeuge (Median von ${n} vergleichbaren Bildern) · höchste Zählung ${hi} am ${date} (${peak}) · Beleglage: ${grade}`,
    seriesNoFigures: "Keine vergleichbare Befliegung: keine Kennzahlen.",
    seriesPeak: {
      confirmed: "bestätigt durch ein zweites Bild innerhalb 20 %",
      single: "Einzelbeobachtung",
      insufficient: "zu wenige Bilder für einen Spitzenwert",
    },
    seriesGrade: {
      insufficient: "nicht ausreichend",
      indicative: "Hinweis",
      supported: "belastbar",
    } as Record<string, string>,
    seriesWithheld: (n: number) =>
      `${n} weitere Bilder aus Esri World Imagery Wayback wurden in der App gezählt; ihre Zählungen stehen nicht in diesem Bericht, solange die Nutzungsbedingungen von Esri für abgeleitete Zählungen ungeklärt sind.`,
    seriesNote:
      "Zählung des Fahrzeugdetektors der App bei seiner Standardschwelle, innerhalb der zum Flugdatum gültigen Grenze der Betriebsfläche, Dächer maskiert. Nur vergleichbare Bilder (≤ 0,25 m, vollständig, Dächer maskiert) gehen in die Kennzahlen ein. Gezählt werden Fahrzeuge unter freiem Himmel an den Flugtagen; keine Bestandsprüfung.",
    seriesImages: "Luftbilder",
    review: "Offene Prüfpunkte",
    reviewNone: "Keine",
    aiCommentary: "KI-Kommentar (KI-generiert)",
    aiCommentaryNote: (
      model: string,
      prompt: string,
      written: string,
      approved: string,
    ) =>
      `KI-generierter Text von ${model} (Vorlage ${prompt}), geschrieben am ${written}, vom Nutzer am ${approved} in den Bericht übernommen. Jede Zahl darin wurde gegen die berechneten Werte der App geprüft; Formulierungen und Schlüsse stammen von der KI und können falsch sein. Keine Zeichnungsentscheidung.`,
    sources: "Datenbasis und Einschränkungen",
    disclaimer:
      "Screening-Schätzung zur Unterstützung des Underwritings - keine ingenieurtechnische, rechtliche oder versicherungstechnische Entscheidung.",
    page: "Seite",
  },
  en: {
    title: "Location report",
    created: "Created",
    model: "Model",
    imageCaption: "Aerial image",
    captured: "captured",
    noImage: "No aerial image available",
    keyFigures: "Key figures",
    hailZone: "Hail zone",
    zoneEstimated: "estimated",
    hailEal: "Hail EAL (expected annual loss)",
    noVehicleCount: "no vehicle count",
    vehicles: "Vehicles",
    detectionModel: "Detection model",
    vehiclesManual: "counted manually",
    vehiclesDetected: "detected",
    vehiclesEstimated: "estimated",
    exposure: "Exposure (vehicle value)",
    area: "Operating area (estimated)",
    boundary: "Boundary of the operating area",
    confidence: "confidence",
    boundaryReview: "review recommended",
    boundaryConfirmed: "confirmed",
    boundaryAutomatic: "determined automatically, not checked",
    manual: "drawn manually",
    boundarySources: {
      alkis: "ALKIS cadastre",
      osm: "OpenStreetMap",
      overture: "Overture Maps",
      aerial: "aerial image (vehicle outline)",
      fused: "several sources combined",
      synthetic: "estimated boundary (circle)",
    } as Record<string, string>,
    business: "Business",
    existing: "Existing business",
    fresh: "New business",
    productLimit: "Maximum indemnity",
    deductible: "Deductible",
    derivation: "How the hail EAL is derived",
    formula: (v: string, f: string, s: string, e: string) =>
      `${v} vehicles × ${f} hail damages per vehicle and year × ${s} loss per vehicle = ${e} per year`,
    formulaModel: (v: string, f: string, s: string, e: string) =>
      `${v} vehicles × ${f} hail events at the lot per year × ${s} average loss per vehicle = ${e} per year`,
    placeholder: "Frequency and loss parameters are not calibrated.",
    stockRange: (n: number, lo: string, hi: string, el: string, eh: string) =>
      `Stock on ${n} archived images: ${lo}–${hi} vehicles, hail EAL ${el} to ${eh} per year`,
    hailHistory: "Hail history (DWD stations)",
    hailHistoryLine: (d: string, n: string, km: string, a: number, b: number) =>
      `${d} hail days per year on average at station ${n} (${km} km, ${a}-${b})`,
    hailHistoryRecent: "Latest",
    hailHistoryNone: "No DWD station with hail observations nearby.",
    hailHistoryFailed: "The hail history could not be loaded.",
    hailHistoryNote:
      "Data basis: Deutscher Wetterdienst. Point observations, not an event catalogue; not used in the EAL.",
    series: "Vehicle stock on archived state aerial images",
    seriesHead: ["Flight", "Image", "Resolution", "Class", "Vehicles", "Range"],
    seriesClass: {
      comparable: "comparable",
      coarse: "coarse",
      display: "shown only",
    } as Record<string, string>,
    seriesByHand: "by hand",
    seriesExcluded: "excluded",
    seriesFigures: (
      typ: string,
      n: number,
      hi: string,
      date: string,
      peak: string,
      grade: string,
    ) =>
      `Typical stock ${typ} vehicles (median of ${n} comparable images) · highest count ${hi} on ${date} (${peak}) · evidence: ${grade}`,
    seriesNoFigures: "No comparable flight: no figures.",
    seriesPeak: {
      confirmed: "confirmed by a second image within 20 %",
      single: "single observation",
      insufficient: "too few images for a peak",
    },
    seriesGrade: {
      insufficient: "insufficient",
      indicative: "indicative",
      supported: "supported",
    } as Record<string, string>,
    seriesWithheld: (n: number) =>
      `${n} further images from Esri World Imagery Wayback were counted in the app; their counts are not part of this report while Esri's terms of use for derived counts are unsettled.`,
    seriesNote:
      "Counts by the app's vehicle detector at its standard threshold, inside the lot outline valid at the flight date, roofs masked. Only comparable images (≤ 0.25 m, complete, roofs masked) enter the figures. Open-air vehicles on the flight days; not a stock audit.",
    seriesImages: "Aerial images",
    review: "Open review points",
    reviewNone: "None",
    aiCommentary: "AI commentary (AI-generated)",
    aiCommentaryNote: (
      model: string,
      prompt: string,
      written: string,
      approved: string,
    ) =>
      `AI-generated text by ${model} (template ${prompt}), written on ${written}, added to the report by the user on ${approved}. Every figure in it was checked against the values the app computed; wording and conclusions come from the AI and can be wrong. Not an underwriting decision.`,
    sources: "Data basis and limitations",
    disclaimer:
      "Screening estimate to support underwriting - not an engineering, legal or insurance decision.",
    page: "Page",
  },
  fr: {
    title: "Rapport de site",
    created: "Créé le",
    model: "Modèle",
    imageCaption: "Image aérienne",
    captured: "prise de vue",
    noImage: "Aucune image aérienne disponible",
    keyFigures: "Chiffres clés",
    hailZone: "Zone de grêle",
    zoneEstimated: "estimée",
    hailEal: "EAL grêle (perte annuelle attendue)",
    noVehicleCount: "aucun nombre de véhicules",
    vehicles: "Véhicules",
    detectionModel: "Modèle de détection",
    vehiclesManual: "comptés manuellement",
    vehiclesDetected: "détectés",
    vehiclesEstimated: "estimés",
    exposure: "Exposition (valeur des véhicules)",
    area: "Surface d’exploitation (estimée)",
    boundary: "Limite de la surface d’exploitation",
    confidence: "confiance",
    boundaryReview: "vérification recommandée",
    boundaryConfirmed: "confirmée",
    boundaryAutomatic: "déterminée automatiquement, non vérifiée",
    manual: "tracée manuellement",
    boundarySources: {
      alkis: "cadastre ALKIS",
      osm: "OpenStreetMap",
      overture: "Overture Maps",
      aerial: "image aérienne (contour des véhicules)",
      fused: "plusieurs sources combinées",
      synthetic: "limite estimée (cercle)",
    } as Record<string, string>,
    business: "Affaire",
    existing: "Portefeuille existant",
    fresh: "Affaire nouvelle",
    productLimit: "Indemnité maximale",
    deductible: "Franchise",
    derivation: "Calcul de l'EAL grêle",
    formula: (v: string, f: string, s: string, e: string) =>
      `${v} véhicules × ${f} dommages de grêle par véhicule et par an × ${s} de dommage par véhicule = ${e} par an`,
    formulaModel: (v: string, f: string, s: string, e: string) =>
      `${v} véhicules × ${f} événements de grêle sur le site par an × ${s} de dommage moyen par véhicule = ${e} par an`,
    placeholder:
      "Les paramètres de fréquence et de dommage ne sont pas calibrés.",
    stockRange: (n: number, lo: string, hi: string, el: string, eh: string) =>
      `Stock sur ${n} images archivées : ${lo}–${hi} véhicules, EAL grêle de ${el} à ${eh} par an`,
    hailHistory: "Historique de grêle (stations DWD)",
    hailHistoryLine: (d: string, n: string, km: string, a: number, b: number) =>
      `${d} jours de grêle par an en moyenne à la station ${n} (${km} km, ${a}-${b})`,
    hailHistoryRecent: "Derniers",
    hailHistoryNone:
      "Aucune station DWD avec observations de grêle à proximité.",
    hailHistoryFailed: "L'historique de grêle n'a pas pu être chargé.",
    hailHistoryNote:
      "Source : Deutscher Wetterdienst. Observations ponctuelles, pas un catalogue d'événements ; non utilisé dans l'EAL.",
    series: "Stock de véhicules sur les orthophotos historiques des Länder",
    seriesHead: ["Vol", "Image", "Résolution", "Classe", "Véhicules", "Plage"],
    seriesClass: {
      comparable: "comparable",
      coarse: "grossière",
      display: "affichée seulement",
    } as Record<string, string>,
    seriesByHand: "à la main",
    seriesExcluded: "exclue",
    seriesFigures: (
      typ: string,
      n: number,
      hi: string,
      date: string,
      peak: string,
      grade: string,
    ) =>
      `Stock typique ${typ} véhicules (médiane de ${n} images comparables) · comptage le plus élevé ${hi} le ${date} (${peak}) · base de preuve : ${grade}`,
    seriesNoFigures: "Aucun vol comparable : pas de chiffres.",
    seriesPeak: {
      confirmed: "confirmé par une seconde image à moins de 20 %",
      single: "observation unique",
      insufficient: "trop peu d'images pour un pic",
    },
    seriesGrade: {
      insufficient: "insuffisante",
      indicative: "indicative",
      supported: "étayée",
    } as Record<string, string>,
    seriesWithheld: (n: number) =>
      `${n} autres images d'Esri World Imagery Wayback ont été comptées dans l'application ; leurs comptages ne figurent pas dans ce rapport tant que les conditions d'utilisation d'Esri pour les comptages dérivés ne sont pas clarifiées.`,
    seriesNote:
      "Comptage du détecteur de véhicules de l'application à son seuil standard, dans la limite de terrain valable à la date du vol, toits masqués. Seules les images comparables (≤ 0,25 m, complètes, toits masqués) entrent dans les chiffres. Véhicules en plein air les jours de vol ; pas un audit de stock.",
    seriesImages: "Orthophotos",
    review: "Points à vérifier",
    reviewNone: "Aucun",
    aiCommentary: "Commentaire IA (généré par l'IA)",
    aiCommentaryNote: (
      model: string,
      prompt: string,
      written: string,
      approved: string,
    ) =>
      `Texte généré par l'IA ${model} (modèle de consigne ${prompt}), rédigé le ${written}, repris dans le rapport par l'utilisateur le ${approved}. Chaque chiffre a été vérifié par rapport aux valeurs calculées par l'application ; les formulations et conclusions viennent de l'IA et peuvent être fausses. Pas une décision de souscription.`,
    sources: "Sources et limites",
    disclaimer:
      "Estimation de screening pour l'aide à la souscription - pas une décision technique, juridique ou d'assurance.",
    page: "Page",
  },
} as const;

const INTL_LOCALE: Record<ReportLocale, string> = {
  de: "de-DE",
  en: "en-GB",
  fr: "fr-FR",
};

/** Lot outline colour on the aerial image (orange, readable on grey roofs). */
const OUTLINE = "#f97316";
const IMAGE_MAX_WIDTH_PX = 1100;
const IMAGE_PAD_RATIO = 0.25;
const MIN_HALF_SPAN_M = 60;

export interface LocationReportInput {
  dealership: AnalyzedDealership;
  locale: ReportLocale;
  /** Localized titles of the open review points, from the renderer. */
  reviewNotes: string[];
  /** The portfolio, to read the site's image series (state flights only). */
  sessionId?: string;
  /** Print notes, review reason and history (opt-in, default off). */
  includeNotes?: boolean;
  /**
   * The portfolio's parameters: the value per vehicle, the net EAL and
   * whether the result was computed with them. Without them (an older
   * caller) the report prints only the site's own value.
   */
  parameters?: RiskParameters;
  /** Measured thresholds of the site-question engines (settings). */
  thresholds?: ThresholdTable;
}

/** History entries printed in a site report (the newest ones). */
const REPORT_HISTORY_ENTRIES = 20;

export async function exportLocationReport(
  input: LocationReportInput,
  series: ExportedSeries | null = null,
): Promise<string | null> {
  const { dealership } = input;
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: LABELS[input.locale].title,
    defaultPath: `${safeFileName(dealership.name)}.pdf`,
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (canceled || !filePath) return null;
  await writeFile(
    filePath,
    Buffer.from(await renderLocationReport(input, series)),
  );
  return filePath;
}

/** Aerial image and hail history fetched, then the PDF built. */
async function renderLocationReport(
  input: LocationReportInput,
  series: ExportedSeries | null,
): Promise<ArrayBuffer> {
  const { image, history } = await fetchReportData(
    input.dealership,
    input.locale,
  );
  return buildLocationReportPdf(input, image, history, new Date(), series);
}

/** Aerial image and hail history of a site; either may be missing. */
async function fetchReportData(
  dealership: AnalyzedDealership,
  locale: ReportLocale,
): Promise<{ image: ReportImage | null; history: HailHistory | null }> {
  const [image, history] = await Promise.all([
    renderAerialImage(dealership, INTL_LOCALE[locale]).catch((err: unknown) => {
      console.warn("Location report: aerial image failed:", err);
      return null;
    }),
    getHailHistory(dealership.lat, dealership.lon).catch((err: unknown) => {
      console.warn("Location report: hail history failed:", err);
      return null;
    }),
  ]);
  return { image, history };
}

/** File names for a batch: each site once, "Name (2).pdf" for a repeat. */
export function batchFileNames(names: string[]): string[] {
  // Every name handed out, so "Name (2)" of a repeat and a site that is
  // itself called "Name (2)" never write the same file.
  const taken = new Set<string>();
  return names.map((name) => {
    const base = safeFileName(name);
    let candidate = base;
    for (let n = 2; taken.has(candidate.toLowerCase()); n++)
      candidate = `${base} (${n})`;
    taken.add(candidate.toLowerCase());
    return `${candidate}.pdf`;
  });
}

/**
 * Site reports for several sites at once: one PDF per site, the same as
 * the single report, into a folder the user picks. Returns the folder and
 * how many reports were written; null when the dialog was cancelled.
 */
export async function exportLocationReports(
  inputs: LocationReportInput[],
  seriesFor: (input: LocationReportInput) => ExportedSeries | null,
): Promise<{ folder: string; count: number } | null> {
  if (inputs.length === 0) return null;
  const W = workflowLabels(inputs[0].locale);
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: W.batch.dialog,
    buttonLabel: W.batch.button,
    properties: ["openDirectory", "createDirectory"],
  });
  if (canceled || filePaths.length === 0) return null;
  const folder = filePaths[0];
  const names = batchFileNames(inputs.map((input) => input.dealership.name));
  let count = 0;
  // One after the other: each report fetches aerial tiles.
  for (const [index, input] of inputs.entries()) {
    const pdf = await renderLocationReport(input, seriesFor(input));
    await writeFile(join(folder, names[index]), Buffer.from(pdf));
    count++;
  }
  return { folder, count };
}

/** Everything one site's pages need, fetched before drawing. */
export interface CombinedReportPart {
  input: LocationReportInput;
  image: ReportImage | null;
  history: HailHistory | null;
  series: ExportedSeries | null;
}

/** Contents lines per page of the combined report. */
const TOC_LINES_PER_PAGE = 40;

/**
 * One PDF of several site reports: a contents page (or more), then the
 * same pages as the single reports, each starting on a new page. Pure
 * apart from jsPDF, so it is unit-tested directly.
 */
export function buildCombinedReportPdf(
  parts: CombinedReportPart[],
  now: Date,
): ArrayBuffer {
  if (parts.length === 0) throw new Error("No sites for the combined report");
  const locale = parts[0].input.locale;
  const L = LABELS[locale];
  const W = workflowLabels(locale);
  const intl = INTL_LOCALE[locale];
  const doc = newReportDoc(locale);
  const tocPages = Math.ceil(parts.length / TOC_LINES_PER_PAGE);
  for (let i = 1; i < tocPages; i++) doc.addPage();
  const startPages: number[] = [];
  for (const part of parts) {
    doc.addPage();
    startPages.push(doc.getNumberOfPages());
    drawLocationReport(
      doc,
      part.input,
      part.image,
      part.history,
      now,
      part.series,
    );
  }

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  for (let page = 1; page <= tocPages; page++) {
    doc.setPage(page);
    let y = 48;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(15, 23, 42);
    doc.text(W.batch.combinedTitle, margin, y);
    y += 16;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(90);
    doc.text(
      `${L.created} ${now.toLocaleDateString(intl)} · ${parts.length}`,
      margin,
      y,
    );
    y += 22;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(W.batch.tocTitle, margin, y);
    y += 16;
    doc.setFontSize(9);
    doc.text(W.batch.tocSite, margin, y);
    doc.text(W.batch.tocPage, pageWidth - margin, y, { align: "right" });
    y += 6;
    doc.setDrawColor(200);
    doc.line(margin, y, pageWidth - margin, y);
    y += 12;
    doc.setFont("helvetica", "normal");
    const first = (page - 1) * TOC_LINES_PER_PAGE;
    for (
      let i = first;
      i < Math.min(parts.length, first + TOC_LINES_PER_PAGE);
      i++
    ) {
      const d = parts[i].input.dealership;
      const line = [d.name, addressWithoutName(d)].filter(Boolean).join(" · ");
      const text = doc.splitTextToSize(line, pageWidth - margin * 2 - 50)[0];
      doc.setTextColor(30);
      doc.text(String(text), margin, y);
      doc.text(String(startPages[i]), pageWidth - margin, y, {
        align: "right",
      });
      doc.link(margin, y - 9, pageWidth - margin * 2, 12, {
        pageNumber: startPages[i],
      });
      y += 15;
    }
    doc.setFontSize(7.5);
    doc.setTextColor(110);
    doc.text(
      doc.splitTextToSize(L.disclaimer, pageWidth - margin * 2),
      margin,
      pageHeight - 28,
    );
  }
  return doc.output("arraybuffer");
}

/**
 * One PDF with all selected sites, into a file the user picks. Returns the
 * file path and how many sites it holds; null when the dialog was
 * cancelled.
 */
export async function exportCombinedLocationReport(
  inputs: LocationReportInput[],
  seriesFor: (input: LocationReportInput) => ExportedSeries | null,
): Promise<{ file: string; count: number } | null> {
  if (inputs.length === 0) return null;
  const W = workflowLabels(inputs[0].locale);
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: W.batch.combinedDialog,
    defaultPath: `${safeFileName(W.batch.combinedTitle)}.pdf`,
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (canceled || !filePath) return null;
  const parts: CombinedReportPart[] = [];
  // One after the other: each report fetches aerial tiles.
  for (const input of inputs) {
    const fetched = await fetchReportData(input.dealership, input.locale);
    parts.push({ input, ...fetched, series: seriesFor(input) });
  }
  await writeFile(
    filePath,
    Buffer.from(buildCombinedReportPdf(parts, new Date())),
  );
  return { file: filePath, count: parts.length };
}

export function safeFileName(name: string): string {
  const cleaned = [...name]
    .map((ch) =>
      ch.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(ch) ? " " : ch,
    )
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || "location").slice(0, 120);
}

// --- Aerial image -------------------------------------------------------

/** Bbox around the lot (or the point) with some margin, at least ±60 m. */
export function reportBbox(
  d: AnalyzedDealership,
): [number, number, number, number] {
  let [west, south, east, north] = [d.lon, d.lat, d.lon, d.lat];
  for (const ring of d.boundary ? outerRings(d.boundary.polygon) : []) {
    for (const [lon, lat] of ring) {
      west = Math.min(west, lon);
      east = Math.max(east, lon);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
  }
  const mPerLat = 111_320;
  const mPerLon = 111_320 * Math.cos((d.lat * Math.PI) / 180);
  const halfLon = Math.max(
    ((east - west) / 2) * (1 + IMAGE_PAD_RATIO * 2),
    MIN_HALF_SPAN_M / mPerLon,
  );
  const halfLat = Math.max(
    ((north - south) / 2) * (1 + IMAGE_PAD_RATIO * 2),
    MIN_HALF_SPAN_M / mPerLat,
  );
  const cLon = (west + east) / 2;
  const cLat = (south + north) / 2;
  return [cLon - halfLon, cLat - halfLat, cLon + halfLon, cLat + halfLat];
}

function mercatorY(lat: number): number {
  const rad = (lat * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + rad / 2));
}

/** Lon/lat → pixel in a Web Mercator mosaic. */
export function toPixel(
  capture: Pick<
    AerialCapture,
    "originLon" | "originLat" | "lonSpan" | "latSpan" | "width" | "height"
  >,
  lon: number,
  lat: number,
): [number, number] {
  const top = mercatorY(capture.originLat);
  const bottom = mercatorY(capture.originLat - capture.latSpan);
  return [
    ((lon - capture.originLon) / capture.lonSpan) * capture.width,
    ((top - mercatorY(lat)) / (top - bottom)) * capture.height,
  ];
}

interface ReportImage {
  dataUri: string;
  width: number;
  height: number;
  caption: string;
}

async function renderAerialImage(
  d: AnalyzedDealership,
  intl: string,
): Promise<ReportImage | null> {
  const bbox = reportBbox(d);
  const capture = await aerialImageForBbox(bbox, Math.min(DETECTION_ZOOM, 19));
  if (!capture.rgba || capture.validTileCount === 0) return null;

  const [x0, y0] = toPixel(capture, bbox[0], bbox[3]);
  const [x1, y1] = toPixel(capture, bbox[2], bbox[1]);
  const left = Math.max(0, Math.floor(x0));
  const top = Math.max(0, Math.floor(y0));
  const width = Math.min(capture.width - left, Math.ceil(x1 - x0));
  const height = Math.min(capture.height - top, Math.ceil(y1 - y0));
  if (width <= 0 || height <= 0) return null;

  const rings = d.boundary ? outerRings(d.boundary.polygon) : [];
  const paths = rings
    .map(
      (ring) =>
        `<polygon points="${ring
          .map(([lon, lat]) => {
            const [x, y] = toPixel(capture, lon, lat);
            return `${(x - left).toFixed(1)},${(y - top).toFixed(1)}`;
          })
          .join(
            " ",
          )}" fill="${OUTLINE}" fill-opacity="0.12" stroke="${OUTLINE}" stroke-width="${Math.max(2, width / 300).toFixed(1)}"/>`,
    )
    .join("");
  const [px, py] = toPixel(capture, d.lon, d.lat);
  const marker = `<circle cx="${(px - left).toFixed(1)}" cy="${(py - top).toFixed(1)}" r="${Math.max(4, width / 160).toFixed(1)}" fill="#ffffff" stroke="#0f172a" stroke-width="2"/>`;
  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${paths}${marker}</svg>`,
  );

  const outWidth = Math.min(IMAGE_MAX_WIDTH_PX, width);
  // Two passes: sharp applies `composite` after `resize`, so the outline is
  // drawn on the full-resolution crop first and the result scaled after.
  const outlined = await sharp(Buffer.from(capture.rgba), {
    raw: { width: capture.width, height: capture.height, channels: 4 },
  })
    .extract({ left, top, width, height })
    .composite([{ input: svg, top: 0, left: 0 }])
    .png()
    .toBuffer();
  const jpeg = await sharp(outlined)
    .removeAlpha()
    .resize({ width: outWidth })
    .jpeg({ quality: 82 })
    .toBuffer();
  const meta = await sharp(jpeg).metadata();
  const chosen = capture.imagery?.chosen;
  return {
    dataUri: `data:image/jpeg;base64,${jpeg.toString("base64")}`,
    width: meta.width ?? outWidth,
    height: meta.height ?? Math.round((height / width) * outWidth),
    caption: chosen
      ? `${chosen.label}${chosen.capturedAt ? ` (${captureDate(chosen.capturedAt, intl)})` : ""} · ${chosen.attribution}`
      : "Esri World Imagery",
  };
}

// --- PDF ---------------------------------------------------------------

/** An empty A4 report document. */
function newReportDoc(locale: ReportLocale): jsPDF {
  return withPdfSafeText(
    new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" }),
    locale,
  );
}

/** Builds the PDF; pure apart from jsPDF, so it is unit-tested directly. */
export function buildLocationReportPdf(
  input: LocationReportInput,
  image: ReportImage | null,
  history: HailHistory | null,
  now: Date,
  series: ExportedSeries | null = null,
): ArrayBuffer {
  const doc = newReportDoc(input.locale);
  drawLocationReport(doc, input, image, history, now, series);
  return doc.output("arraybuffer");
}

/**
 * Draws one site report onto the current (empty) page of `doc` and the
 * pages after it; the footer numbers the pages of this report only, so the
 * same pages serve the single report and the combined document.
 */
function drawLocationReport(
  doc: jsPDF,
  input: LocationReportInput,
  image: ReportImage | null,
  history: HailHistory | null,
  now: Date,
  series: ExportedSeries | null,
): void {
  const startPage = doc.getNumberOfPages();
  const { dealership: d, locale } = input;
  const L = LABELS[locale];
  const intl = INTL_LOCALE[locale];
  // The PDF standard fonts have no narrow no-break space (fr groups
  // thousands with it) and mis-measure the no-break space before "€".
  const plain = (text: string): string => text.replace(/[\u00a0\u202f]/g, " ");
  const eur = (n: number | undefined): string =>
    n == null
      ? "-"
      : plain(
          new Intl.NumberFormat(intl, {
            style: "currency",
            currency: "EUR",
            // "€" is outside the standard fonts' encoding and swallows
            // the following space in running text; the code reads cleanly.
            currencyDisplay: "code",
            maximumFractionDigits: 0,
          }).format(n),
        );
  const num = (n: number | undefined, digits = 0): string =>
    n == null
      ? "-"
      : plain(
          new Intl.NumberFormat(intl, { maximumFractionDigits: digits }).format(
            n,
          ),
        );
  const pct = (n: number | undefined): string =>
    n == null ? "-" : `${Math.round(n * 100)} %`;

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;
  let y = 48;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  for (const line of doc.splitTextToSize(d.name, contentWidth) as string[]) {
    doc.text(line, margin, y);
    y += 19;
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(90);
  const address = addressWithoutName(d);
  if (address) {
    doc.text(doc.splitTextToSize(address, contentWidth), margin, y);
    y += 13;
  }
  doc.text(
    `${L.title} · ${L.created} ${now.toLocaleDateString(intl)} · ${L.model} ${d.risk?.modelVersion ?? RISK_MODEL_VERSION} · App ${APP_VERSION}`,
    margin,
    y,
  );
  y += 14;

  // Aerial image, capped so the page keeps room for the figures.
  const maxImageHeight = 215;
  if (image) {
    let w = contentWidth;
    let h = (image.height / image.width) * w;
    if (h > maxImageHeight) {
      h = maxImageHeight;
      w = (image.width / image.height) * h;
    }
    doc.addImage(image.dataUri, "JPEG", margin, y, w, h);
    y += h + 11;
    doc.setFontSize(7.5);
    doc.setTextColor(110);
    doc.text(
      doc.splitTextToSize(`${L.imageCaption}: ${image.caption}`, contentWidth),
      margin,
      y,
    );
    y += 12;
  } else {
    doc.setFontSize(9);
    doc.setTextColor(110);
    doc.text(L.noImage, margin, y + 10);
    y += 22;
  }

  const zone = dealershipHailZone(d);
  const detection = d.detection;
  const vehicles = countedVehicles(detection);
  const detector = countingModel(detection);
  const vehicleSource =
    detection?.manualVehicleCount != null
      ? L.vehiclesManual
      : detection?.model === "stub-area-heuristic"
        ? L.vehiclesEstimated
        : detection
          ? L.vehiclesDetected
          : "";
  const boundary = d.boundary;
  const boundaryState = boundary?.reviewRequired
    ? L.boundaryReview
    : boundary?.confirmedAt
      ? L.boundaryConfirmed
      : boundary && boundary.source !== "manual"
        ? L.boundaryAutomatic
        : "";
  const C = contractLabels(locale);
  const provenance = siteProvenance(d);
  const value = input.parameters
    ? vehicleValue(d, input.parameters)
    : d.vehicleValueEur != null
      ? { eur: d.vehicleValueEur, source: "site" as const }
      : null;
  const ealNet = input.parameters
    ? siteNetCells(d, input.parameters).ealNet
    : null;
  const rows: Array<[string, string]> = [
    [
      L.hailZone,
      zone
        ? // The postcode zone names its model: an own zoning, no tariff zone.
          `${zone.zone}${zone.source === "estimated" ? ` (${L.zoneEstimated})` : zone.source === "postcode" ? ` (${sourceName(locale, "postcode")})` : ""}`
        : "-",
    ],
    // Without a vehicle count there is no EAL: "0" would read as no risk.
    [
      L.hailEal,
      siteProvenance(d).ealStatus === "noCount"
        ? noEalText(d, locale) || L.noVehicleCount
        : eur(d.risk?.eal),
    ],
    ...(ealNet == null
      ? []
      : [
          [C.netEal, `${eur(ealNet)} (${netEalHint([d], locale, true)})`] as [
            string,
            string,
          ],
        ]),
    [
      L.vehicles,
      vehicles == null
        ? isCountUnavailable(detection)
          ? C.noImage
          : "-"
        : [
            `${num(vehicles)}${vehicleSource ? ` (${vehicleSource})` : ""}`,
            provenance.imageDate
              ? C.image(reportDate(provenance.imageDate, locale))
              : detection?.imagery
                ? C.imageUndated
                : "",
          ]
            .filter(Boolean)
            .join(" · "),
    ],
    ...(detector ? [[L.detectionModel, detector] as [string, string]] : []),
    ...(d.declaredVehicles != null
      ? [[C.declaredVehicles, num(d.declaredVehicles)] as [string, string]]
      : []),
    ...(value
      ? [
          [
            C.valuePerVehicle,
            `${eur(value.eur)} (${C.valueSource[value.source]})`,
          ] as [string, string],
        ]
      : []),
    [
      L.exposure,
      `${eur(d.risk?.exposureEur)}${
        d.risk ? ` (${C.exposureSource[siteExposureSource(d)]})` : ""
      }`,
    ],
    [L.area, boundary ? `${num(boundary.areaSqm)} m²` : "-"],
    [
      L.boundary,
      boundary
        ? [
            boundarySourceText(boundary.source, L),
            `${L.confidence} ${pct(boundary.confidence)}`,
            boundaryState,
          ]
            .filter(Boolean)
            .join(" · ")
        : "-",
    ],
  ];
  // The underwriter's own decision record, not an assessment of the app.
  const W = workflowLabels(locale);
  const reviewStatus = [
    W.reviewStatus[d.review?.status ?? "open"],
    d.review?.editor,
    d.review ? reportDate(d.review.at, locale) : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
  // Two pairs per row, so the contract terms fit on the first page. Terms
  // that are not set show "-": a missing sum insured is information.
  const contractRows = [
    [
      C.contractId,
      d.contractId ?? "-",
      L.business,
      // As in the app: a location not marked as existing is new business.
      d.insured === true ? L.existing : L.fresh,
    ],
    [C.sumInsured, eur(d.assetValue), L.productLimit, eur(d.productLimitEur)],
    [
      L.deductible,
      deductibleText(d, locale, eur) || "-",
      C.protection,
      // Next to a full EAL, "hail net" alone read as if it were priced in.
      hasProtection(d, input.thresholds)
        ? `${protectionText(d, locale, input.thresholds)} (${C.protectionNotInEal})`
        : protectionText(d, locale, input.thresholds),
    ],
    [W.headings.reviewStatus, reviewStatus, "", ""],
  ];

  autoTable(doc, {
    startY: y,
    head: [[L.keyFigures, ""]],
    body: rows,
    theme: "grid",
    margin: { left: margin, right: margin },
    styles: { fontSize: 8.5, cellPadding: 3.5, textColor: 20 },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 170, textColor: 80 } },
  });
  y =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? y;
  autoTable(doc, {
    startY: y + 8,
    head: [[C.contractTitle, "", "", ""]],
    body: contractRows,
    theme: "grid",
    rowPageBreak: "avoid",
    margin: { left: margin, right: margin, bottom: 60 },
    styles: { fontSize: 8.5, cellPadding: 3, textColor: 20 },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: "bold" },
    columnStyles: {
      0: { cellWidth: 108, textColor: 80 },
      1: { cellWidth: 150 },
      2: { cellWidth: 104, textColor: 80 },
    },
  });
  y =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? y;
  y += 16;

  // Keeps text clear of the footer; long source lists continue on page 2.
  const footerTop = pageHeight - 52;
  const ensureRoom = (height: number): void => {
    if (y + height <= footerTop) return;
    doc.addPage();
    y = 48;
  };
  const section = (title: string): void => {
    ensureRoom(26);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(title, margin, y);
    y += 12;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(40);
  };
  const paragraph = (text: string, color = 40, size = 8.5): void => {
    const lineHeight = size * 1.24;
    doc.setFontSize(size);
    doc.setTextColor(color);
    const lines = doc.splitTextToSize(text, contentWidth) as string[];
    ensureRoom(lines.length * lineHeight);
    doc.text(lines, margin, y, { lineHeightFactor: 1.24 });
    y += lines.length * lineHeight + 2;
  };

  // Without a vehicle count there is no EAL to derive: "0 vehicles × … =
  // 0 EUR" below "no vehicle count" would read as a computed zero.
  const detail =
    siteProvenance(d).ealStatus === "noCount"
      ? undefined
      : d.risk?.ealBreakdown?.hailDetail;
  if (detail) {
    section(L.derivation);
    paragraph(
      (detail.hailModel ? L.formulaModel : L.formula)(
        num(detail.vehicles),
        num(detail.frequency, 5),
        eur(detail.meanSeverityEur),
        eur(d.risk?.ealBreakdown?.hail),
      ),
    );
    const stock = detail.stockRange;
    if (stock)
      paragraph(
        L.stockRange(
          stock.images,
          num(stock.vehiclesLow),
          num(stock.vehiclesHigh),
          eur(stock.ealLow),
          eur(stock.ealHigh),
        ),
      );
    // The calibration status the site was scored with (placeholder, own
    // values or calibrated), not always "placeholder".
    paragraph(
      plainCalibration(siteCalibrationText(d, locale) ?? L.placeholder, locale),
      100,
    );
  }
  // Also without an EAL: the exposure depends on the parameters too.
  if (detail || d.risk?.parametersId) {
    if (!detail) {
      section(L.derivation);
      paragraph(noEalText(d, locale));
    }
    if (d.risk?.parametersId)
      paragraph(`${C.parametersId}: ${d.risk.parametersId}`, 100, 7.5);
    if (input.parameters && computedWithCurrent(d, input.parameters) === false)
      paragraph(C.siteParametersStale);
    y += 4;
  }

  section(L.hailHistory);
  // The same station the detail dialog opens on (nearest, or a nearby one
  // whose record ends later), so dialog and report print the same figures.
  const nearest = history ? defaultHailStation(history.stations) : null;
  if (!history) paragraph(L.hailHistoryFailed, 100);
  else if (!nearest) paragraph(L.hailHistoryNone, 100);
  else {
    paragraph(
      L.hailHistoryLine(
        num(nearest.hailDaysPerYear, 1),
        nearest.name,
        num(nearest.distanceKm, 1),
        nearest.firstYear,
        nearest.lastYear,
      ),
    );
    if (nearest.recentHailDates.length > 0)
      paragraph(
        `${L.hailHistoryRecent}: ${nearest.recentHailDates
          .map((date) =>
            new Date(`${date}T00:00:00Z`).toLocaleDateString(intl, {
              timeZone: "UTC",
            }),
          )
          .join(", ")}`,
      );
  }
  paragraph(L.hailHistoryNote, 100);
  y += 4;

  if (series) {
    section(L.series);
    const date = (iso: string | null): string =>
      iso
        ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString(intl, {
            timeZone: "UTC",
          })
        : "-";
    autoTable(doc, {
      startY: y,
      head: [[...L.seriesHead]],
      body: series.rows.map((row) => [
        date(row.capturedAt),
        row.label,
        row.resolutionM == null ? "-" : `${num(row.resolutionM, 2)} m`,
        [
          row.comparability ? L.seriesClass[row.comparability] : "-",
          row.excluded ? L.seriesExcluded : "",
        ]
          .filter(Boolean)
          .join(", "),
        row.count == null
          ? "-"
          : `${num(row.count)}${row.byHand ? ` (${L.seriesByHand})` : ""}`,
        row.band ? `${num(row.band.low)}-${num(row.band.high)}` : "-",
      ]),
      theme: "grid",
      margin: { left: margin, right: margin, bottom: 60 },
      styles: { fontSize: 7.5, cellPadding: 2.5, textColor: 20 },
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: 255,
        fontStyle: "bold",
      },
      columnStyles: { 4: { halign: "right" }, 5: { halign: "right" } },
    });
    y =
      ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
        ?.finalY ?? y) + 12;
    const f = series.figures;
    if (f.typical != null && f.highest) {
      paragraph(
        L.seriesFigures(
          num(Math.round(f.typical)),
          f.comparable,
          num(f.highest.count),
          date(f.highest.capturedAt),
          f.grade === "insufficient"
            ? L.seriesPeak.insufficient
            : f.peakConfirmed
              ? L.seriesPeak.confirmed
              : L.seriesPeak.single,
          L.seriesGrade[f.grade],
        ),
      );
    } else {
      paragraph(L.seriesNoFigures, 100);
    }
    paragraph(L.seriesNote, 100, 7.5);
    if (series.withheld > 0)
      paragraph(L.seriesWithheld(series.withheld), 100, 7.5);
    paragraph(`${L.seriesImages}: ${series.attributions.join("; ")}`, 100, 7.5);
    y += 4;
  }

  section(L.review);
  paragraph(
    input.reviewNotes.length > 0
      ? input.reviewNotes.map((note) => `- ${note}`).join("\n")
      : L.reviewNone,
  );
  y += 4;

  // Optional AI commentary: only what the user took into the report, only
  // while it describes this result, and only sentences that pass the
  // figure check again (shared/report-commentary.ts).
  const commentary = reportCommentary(d);
  if (commentary) {
    const c = commentary.commentary;
    section(L.aiCommentary);
    paragraph(commentary.sentences.join(" "));
    paragraph(
      L.aiCommentaryNote(
        c.model,
        c.promptId,
        new Date(c.createdAt).toLocaleDateString(intl),
        new Date(c.approvedAt).toLocaleDateString(intl),
      ),
      100,
      7.5,
    );
    y += 4;
  }

  if (input.includeNotes) {
    if (d.review?.reason) {
      section(`${W.headings.reviewStatus}: ${W.headings.reviewReason}`);
      paragraph(d.review.reason);
      y += 4;
    }
    if (d.notes?.trim()) {
      section(W.headings.notes);
      paragraph(d.notes);
      y += 4;
    }
    const entries = (d.history ?? []).slice(-REPORT_HISTORY_ENTRIES).reverse();
    if (entries.length > 0) {
      section(W.history.sheet);
      for (const change of entries) {
        const [at, what, field, from, to, editor, reason] = historyCells(
          locale,
          change,
        );
        paragraph(
          [
            reportDateTime(at, locale),
            [what, field].filter(Boolean).join(" – "),
            // A first value has no "before": only what was set.
            from ? `${from} -> ${to || "-"}` : to,
            editor,
            reason,
          ]
            .filter(Boolean)
            .join(" · "),
          60,
          7.5,
        );
      }
      y += 4;
    }
  }

  section(L.sources);
  for (const line of evidenceLines(d, locale)) paragraph(`- ${line}`, 70, 7.5);

  // Footer: disclaimer on every page (the sources can spill onto a second).
  const pages = doc.getNumberOfPages();
  for (let page = startPage; page <= pages; page++) {
    doc.setPage(page);
    doc.setFontSize(7.5);
    doc.setTextColor(110);
    doc.text(
      doc.splitTextToSize(L.disclaimer, contentWidth - 50),
      margin,
      pageHeight - 28,
    );
    doc.text(
      `${L.page} ${page - startPage + 1}/${pages - startPage + 1}`,
      pageWidth - margin,
      pageHeight - 28,
      {
        align: "right",
      },
    );
  }
}

/** "Name, 01219 Dresden" → "01219 Dresden": the name is the title already. */
export function addressWithoutName(d: AnalyzedDealership): string | undefined {
  const prefix = `${d.name}, `;
  return d.address?.startsWith(prefix)
    ? d.address.slice(prefix.length)
    : d.address;
}

/** Capture date in the report's language ("07.04.2024"), not as ISO text. */
function captureDate(capturedAt: string, intl: string): string {
  const date = new Date(capturedAt);
  return Number.isNaN(date.getTime())
    ? capturedAt.slice(0, 10)
    : date.toLocaleDateString(intl, {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone: "UTC",
      });
}

function boundarySourceText(
  source: string,
  labels: (typeof LABELS)[ReportLocale],
): string {
  // The source in words, as in the app; never the engine's internal
  // provider code ("alkis-vehicle-parcels").
  return source === "manual"
    ? labels.manual
    : (labels.boundarySources[source] ?? source);
}

/**
 * Source, method and limitations of every evidence record in the report's
 * language (`shared/provenance-text.ts`), deduplicated, with the boundary
 * engine's own account of how it chose the lot. The detail dialog no longer
 * shows that account, so the report is where it is kept.
 */
export function evidenceLines(
  d: AnalyzedDealership,
  locale: ReportLocale,
): string[] {
  const detected = detectionEvidence(d.detection);
  const records: RiskEvidence[] = [
    ...(d.risk?.evidence ?? []),
    ...(d.boundary?.evidence ? [d.boundary.evidence] : []),
    ...(detected ? [detected] : []),
  ];
  const lines = new Set<string>();
  for (const e of records) {
    lines.add(evidenceText(e, locale));
  }
  for (const reason of d.boundary?.quality?.reasons ?? [])
    lines.add(provenanceText(reason, locale));
  for (const limitation of [
    ...records.flatMap((e) => e.limitations),
    ...siteLimitations(d),
  ]) {
    lines.add(limitationText(d, limitation, locale));
  }
  // Never cut: a dropped limitation would go unnoticed. The report breaks
  // onto further pages by itself.
  return [...lines];
}
