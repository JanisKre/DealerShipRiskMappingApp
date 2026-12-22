import {
  IMAGERY_RECOUNT,
  type ContractField,
  type DealershipChange,
  type DealershipChangeKind,
  type ParameterChange,
  type ParameterLogEntry,
  type ReviewStatus,
} from "@shared/types";
import type { DiffStatus } from "@shared/portfolio-diff";
import { siteAnswerText, type ExportLocale } from "./export-content";
import { reportDate } from "./report-format";

/**
 * Export texts of the underwriting workflow: review decision, notes and
 * history, the portfolio comparison, the PDF's accumulation table and
 * footer. Kept apart from `export-content.ts` so the workflow parts can
 * change without touching the risk texts.
 */

const LABELS = {
  de: {
    reviewStatus: {
      open: "Offen",
      write: "Zeichnen",
      conditions: "Mit Auflagen",
      decline: "Ablehnen",
    } satisfies Record<ReviewStatus, string>,
    reviewStatusNote:
      "Prüfstatus: eigene Entscheidung des Underwritings, keine Empfehlung der App.",
    headings: {
      reviewStatus: "Prüfstatus",
      reviewReason: "Begründung",
      reviewEditor: "Kürzel",
      reviewAt: "Entschieden am",
      notes: "Notizen",
      reviewPoints: "Prüfpunkte",
      limit: "Höchstentschädigung",
      nameAddress: "Standort / Adresse",
    },
    reviewPoints: {
      boundary: "Grenze prüfen",
      noCount: "keine Fahrzeugzahl",
      notAnalyzed: "nicht analysiert",
    },
    history: {
      sheet: "Verlauf",
      headings: [
        "Standort",
        "Zeitpunkt",
        "Änderung",
        "Feld",
        "Vorher",
        "Nachher",
        "Kürzel",
        "Begründung",
      ],
      kinds: {
        analyzed: "analysiert",
        boundaryConfirmed: "Grenze bestätigt",
        boundaryChanged: "Grenze geändert",
        vehicleCountChanged: "Fahrzeugzahl geändert",
        vehiclesReviewed: "Fahrzeuge geprüft",
        businessTypeChanged: "Geschäftsart geändert",
        reviewed: "Prüfpunkte erledigt",
        reviewUndone: "Bestätigung zurückgenommen",
        contractChanged: "Vertragsdaten geändert",
        reviewStatusChanged: "Prüfstatus geändert",
        siteAnswerChanged: "Standortfrage beantwortet",
        locationChanged: "Adresse oder Position korrigiert",
      } satisfies Record<DealershipChangeKind, string>,
      renewal: "Bestandsaktualisierung",
      recount: "Neuzählung auf Bild vom {date}",
      recountUndated: "Neuzählung auf Bild ohne Datum",
    },
    fields: {
      assetValue: "Versicherungssumme",
      vehicleValueEur: "Wert je Fahrzeug",
      productLimitEur: "Höchstentschädigung",
      deductibleEur: "Selbstbehalt",
      deductibleText: "Selbstbehalt laut Angabe",
      declaredVehicles: "Gemeldete Fahrzeuge",
      insured: "Geschäftsart",
      group: "Gruppe",
      salesPartner: "Vertriebspartner",
      subPortfolio: "Teilportfolio",
      contractId: "Vertragsnummer / Standort-ID",
    } satisfies Record<ContractField, string>,
    existing: "Bestand",
    fresh: "Neugeschäft",
    notesAppendix: "Notizen und Prüfentscheidungen",
    comparison: {
      dialog: "Vergleich exportieren",
      sheet: "Vergleich",
      totalsSheet: "Summen",
      before: "vorher",
      after: "nachher",
      delta: "Δ",
      status: "Status",
      baseline: "Vergleichsstand",
      current: "Aktuell",
      statuses: {
        added: "neu",
        removed: "entfallen",
        changed: "geändert",
        unchanged: "unverändert",
      } satisfies Record<DiffStatus, string>,
      figures: {
        sites: "Standorte",
        declined: "Abgelehnte Standorte (nicht in den Summen)",
        vehicles: "Fahrzeuge",
        exposure: "Exposure (EUR)",
        eal: "Hagel-EAL (EUR/Jahr)",
        hailZone: "Hagelzone",
        assetValue: "Versicherungssumme (EUR)",
        limit: "Höchstentschädigung (EUR)",
        deductible: "Selbstbehalt (EUR)",
        accumulation: "Kumul-Exposure (EUR)",
        accumulations: "Kumulationen (≥ 2 Standorte)",
        largestAccumulation: "Größte Kumulation, Exposure (EUR)",
      },
    },
    pdf: {
      page: "Seite",
      selection: (n: number, m: number) =>
        `Gefilterte Auswahl: ${n} von ${m} Standorten`,
      selectionAccumulation: (m: number) =>
        `Kumulationen sind über das ganze Portfolio (${m} Standorte) berechnet und für die ausgewählten Standorte gezeigt; Anzahl, Fahrzeuge und Exposure einer Kumulation umfassen auch nicht ausgewählte Standorte.`,
      accumulationTitle: "Kumulationen und Kapazität",
      accumulationHead: [
        "Kumulation",
        "Standorte",
        "Fahrzeuge",
        "Exposure",
        "Hagelzone",
        "Summe Höchstentschädigungen",
        "Anteil Exposure",
      ],
      accumulationNone: "Keine Kumulation von zwei oder mehr Standorten.",
    },
    batch: {
      dialog: "Ordner für die Standortberichte",
      button: "Hier speichern",
      combinedDialog: "Ein PDF mit allen gewählten Standorten",
      combinedTitle: "Standortberichte",
      tocTitle: "Inhalt",
      tocSite: "Standort",
      tocPage: "Seite",
    },
  },
  en: {
    reviewStatus: {
      open: "Open",
      write: "Write",
      conditions: "With conditions",
      decline: "Decline",
    } satisfies Record<ReviewStatus, string>,
    reviewStatusNote:
      "Review status: the underwriter's own decision, not a recommendation of the app.",
    headings: {
      reviewStatus: "Review status",
      reviewReason: "Reason",
      reviewEditor: "Editor",
      reviewAt: "Decided on",
      notes: "Notes",
      reviewPoints: "Review points",
      limit: "Maximum indemnity",
      nameAddress: "Site / address",
    },
    reviewPoints: {
      boundary: "check boundary",
      noCount: "no vehicle count",
      notAnalyzed: "not analyzed",
    },
    history: {
      // Not "History": Excel reserves that sheet name and ExcelJS throws.
      sheet: "Change history",
      headings: [
        "Site",
        "Time",
        "Change",
        "Field",
        "Before",
        "After",
        "Editor",
        "Reason",
      ],
      kinds: {
        analyzed: "analyzed",
        boundaryConfirmed: "boundary confirmed",
        boundaryChanged: "boundary changed",
        vehicleCountChanged: "vehicle count changed",
        vehiclesReviewed: "vehicles reviewed",
        businessTypeChanged: "business type changed",
        reviewed: "review points checked",
        reviewUndone: "confirmation undone",
        contractChanged: "contract data changed",
        reviewStatusChanged: "review status changed",
        siteAnswerChanged: "site question answered",
        locationChanged: "address or position corrected",
      } satisfies Record<DealershipChangeKind, string>,
      renewal: "renewal import",
      recount: "recounted on image of {date}",
      recountUndated: "recounted on an undated image",
    },
    fields: {
      assetValue: "Sum insured",
      vehicleValueEur: "Value per vehicle",
      productLimitEur: "Maximum indemnity",
      deductibleEur: "Deductible",
      deductibleText: "Deductible as stated",
      declaredVehicles: "Declared vehicles",
      insured: "Business type",
      group: "Group",
      salesPartner: "Sales partner",
      subPortfolio: "Sub-portfolio",
      contractId: "Contract number / site ID",
    } satisfies Record<ContractField, string>,
    existing: "existing business",
    fresh: "new business",
    notesAppendix: "Notes and review decisions",
    comparison: {
      dialog: "Export comparison",
      sheet: "Comparison",
      totalsSheet: "Totals",
      before: "before",
      after: "after",
      delta: "Δ",
      status: "Status",
      baseline: "Baseline",
      current: "Current",
      statuses: {
        added: "added",
        removed: "removed",
        changed: "changed",
        unchanged: "unchanged",
      } satisfies Record<DiffStatus, string>,
      figures: {
        sites: "Sites",
        declined: "Declined sites (not in the totals)",
        vehicles: "Vehicles",
        exposure: "Exposure (EUR)",
        eal: "Hail EAL (EUR/year)",
        hailZone: "Hail zone",
        assetValue: "Sum insured (EUR)",
        limit: "Maximum indemnity (EUR)",
        deductible: "Deductible (EUR)",
        accumulation: "Accumulation exposure (EUR)",
        accumulations: "Accumulations (≥ 2 sites)",
        largestAccumulation: "Largest accumulation, exposure (EUR)",
      },
    },
    pdf: {
      page: "Page",
      selection: (n: number, m: number) =>
        `Filtered selection: ${n} of ${m} sites`,
      selectionAccumulation: (m: number) =>
        `Accumulations are computed over the whole portfolio (${m} sites) and shown for the selected sites; an accumulation's count, vehicles and exposure include sites outside the selection.`,
      accumulationTitle: "Accumulations and capacity",
      accumulationHead: [
        "Accumulation",
        "Sites",
        "Vehicles",
        "Exposure",
        "Hail zone",
        "Sum of maximum indemnities",
        "Share of exposure",
      ],
      accumulationNone: "No accumulation of two or more sites.",
    },
    batch: {
      dialog: "Folder for the site reports",
      button: "Save here",
      combinedDialog: "One PDF with all selected sites",
      combinedTitle: "Site reports",
      tocTitle: "Contents",
      tocSite: "Site",
      tocPage: "Page",
    },
  },
  fr: {
    reviewStatus: {
      open: "Ouvert",
      write: "Souscrire",
      conditions: "Avec conditions",
      decline: "Refuser",
    } satisfies Record<ReviewStatus, string>,
    reviewStatusNote:
      "Statut d'examen : décision propre du souscripteur, pas une recommandation de l'application.",
    headings: {
      reviewStatus: "Statut d'examen",
      reviewReason: "Motif",
      reviewEditor: "Initiales",
      reviewAt: "Décidé le",
      notes: "Notes",
      reviewPoints: "Points à vérifier",
      limit: "Indemnité maximale",
      nameAddress: "Site / adresse",
    },
    reviewPoints: {
      boundary: "vérifier la limite",
      noCount: "pas de nombre de véhicules",
      notAnalyzed: "non analysé",
    },
    history: {
      sheet: "Historique",
      headings: [
        "Site",
        "Moment",
        "Modification",
        "Champ",
        "Avant",
        "Après",
        "Initiales",
        "Motif",
      ],
      kinds: {
        analyzed: "analysé",
        boundaryConfirmed: "limite confirmée",
        boundaryChanged: "limite modifiée",
        vehicleCountChanged: "nombre de véhicules modifié",
        vehiclesReviewed: "véhicules vérifiés",
        businessTypeChanged: "type d'affaire modifié",
        reviewed: "points vérifiés",
        reviewUndone: "confirmation annulée",
        contractChanged: "données du contrat modifiées",
        reviewStatusChanged: "statut d'examen modifié",
        siteAnswerChanged: "réponse à une question sur le site",
        locationChanged: "adresse ou position corrigée",
      } satisfies Record<DealershipChangeKind, string>,
      renewal: "mise à jour du portefeuille",
      recount: "recompté sur l’image du {date}",
      recountUndated: "recompté sur une image non datée",
    },
    fields: {
      assetValue: "Somme assurée",
      vehicleValueEur: "Valeur par véhicule",
      productLimitEur: "Indemnité maximale",
      deductibleEur: "Franchise",
      deductibleText: "Franchise selon indication",
      declaredVehicles: "Véhicules déclarés",
      insured: "Type d'affaire",
      group: "Groupe",
      salesPartner: "Partenaire commercial",
      subPortfolio: "Sous-portefeuille",
      contractId: "Numéro de contrat / ID du site",
    } satisfies Record<ContractField, string>,
    existing: "portefeuille existant",
    fresh: "affaire nouvelle",
    notesAppendix: "Notes et décisions d'examen",
    comparison: {
      dialog: "Exporter la comparaison",
      sheet: "Comparaison",
      totalsSheet: "Totaux",
      before: "avant",
      after: "après",
      delta: "Δ",
      status: "Statut",
      baseline: "Référence",
      current: "Actuel",
      statuses: {
        added: "ajouté",
        removed: "retiré",
        changed: "modifié",
        unchanged: "inchangé",
      } satisfies Record<DiffStatus, string>,
      figures: {
        sites: "Sites",
        declined: "Sites refusés (hors des totaux)",
        vehicles: "Véhicules",
        exposure: "Exposition (EUR)",
        eal: "EAL grêle (EUR/an)",
        hailZone: "Zone de grêle",
        assetValue: "Somme assurée (EUR)",
        limit: "Indemnité maximale (EUR)",
        deductible: "Franchise (EUR)",
        accumulation: "Exposition du cumul (EUR)",
        accumulations: "Cumuls (≥ 2 sites)",
        largestAccumulation: "Plus grand cumul, exposition (EUR)",
      },
    },
    pdf: {
      page: "Page",
      selection: (n: number, m: number) =>
        `Sélection filtrée : ${n} sur ${m} sites`,
      selectionAccumulation: (m: number) =>
        `Les cumuls sont calculés sur l'ensemble du portefeuille (${m} sites) et affichés pour les sites sélectionnés ; le nombre, les véhicules et l'exposition d'un cumul incluent des sites hors sélection.`,
      accumulationTitle: "Cumuls et capacité",
      accumulationHead: [
        "Cumul",
        "Sites",
        "Véhicules",
        "Exposition",
        "Zone de grêle",
        "Somme des indemnités maximales",
        "Part de l'exposition",
      ],
      accumulationNone: "Aucun cumul de deux sites ou plus.",
    },
    batch: {
      dialog: "Dossier pour les rapports de site",
      button: "Enregistrer ici",
      combinedDialog: "Un PDF avec tous les sites sélectionnés",
      combinedTitle: "Rapports de site",
      tocTitle: "Sommaire",
      tocSite: "Site",
      tocPage: "Page",
    },
  },
} as const;

export type WorkflowLabels = (typeof LABELS)["de"];

export function workflowLabels(locale: ExportLocale = "en"): WorkflowLabels {
  return LABELS[locale] as WorkflowLabels;
}

/** A recorded value as text: amounts in EUR, flags as business type. */
export function changeValueText(
  locale: ExportLocale,
  field: ContractField | undefined,
  value: DealershipChange["before"],
): string {
  const L = workflowLabels(locale);
  if (value === undefined) return "";
  if (typeof value === "boolean") return value ? L.existing : L.fresh;
  if (typeof value === "number") {
    const intl = { de: "de-DE", en: "en-GB", fr: "fr-FR" }[locale];
    return field === "assetValue" ||
      field === "vehicleValueEur" ||
      field === "productLimitEur" ||
      field === "deductibleEur"
      ? new Intl.NumberFormat(intl, {
          style: "currency",
          currency: "EUR",
          maximumFractionDigits: 0,
        }).format(value)
      : String(value);
  }
  return value;
}

/**
 * One history entry as the cells of the history sheet (without the site).
 * The first cell is the ISO timestamp: the sheet writes it as a date cell,
 * the PDF in local time.
 */
export function historyCells(
  locale: ExportLocale,
  change: DealershipChange,
): string[] {
  const L = workflowLabels(locale);
  if (change.kind === "siteAnswerChanged") {
    const S = siteAnswerText(locale, change);
    return [
      change.at,
      S.by
        ? `${L.history.kinds.siteAnswerChanged} (${S.by})`
        : L.history.kinds.siteAnswerChanged,
      S.question,
      S.before,
      S.after,
      change.editor ?? "",
      change.reason ?? "",
    ];
  }
  const what =
    change.kind === "reviewStatusChanged" && change.value
      ? `${L.history.kinds.reviewStatusChanged}: ${
          L.reviewStatus[change.value as ReviewStatus] ?? change.value
        }`
      : change.kind === "contractChanged" && change.value === "renewal"
        ? `${L.history.kinds.contractChanged} (${L.history.renewal})`
        : change.kind === "vehicleCountChanged" &&
            change.value === IMAGERY_RECOUNT
          ? `${L.history.kinds.vehicleCountChanged} (${
              change.imageDate
                ? L.history.recount.replace(
                    "{date}",
                    reportDate(change.imageDate, locale),
                  )
                : L.history.recountUndated
            })`
          : L.history.kinds[change.kind];
  const from =
    change.before !== undefined
      ? changeValueText(locale, change.field, change.before)
      : change.from != null
        ? String(change.from)
        : "";
  const to =
    change.after !== undefined
      ? changeValueText(locale, change.field, change.after)
      : change.to != null
        ? String(change.to)
        : "";
  return [
    change.at,
    what,
    change.field ? L.fields[change.field] : "",
    from,
    to,
    change.editor ?? "",
    change.reason ?? "",
  ];
}

/**
 * Portfolio-level parameter change log (who, when, which parameter
 * old → new, calibration status). Parameter names stay the technical keys
 * of the risk parameters, which the methodology sheet and docs use too; the
 * calibration fields, which are not risk parameters, get a readable name.
 */
const PARAMETER_LOG_LABELS = {
  de: {
    sheet: "Parameterverlauf",
    title: "Parameteränderungen des Portfolios",
    headings: [
      "Zeitpunkt",
      "Kürzel",
      "Parameter",
      "Vorher",
      "Nachher",
      "Kalibrierungsstatus",
      "Quelle der Kalibrierung",
    ],
    status: {
      placeholder: "Platzhalter",
      own: "Eigene Werte",
      calibrated: "Kalibriert",
    },
    fields: {
      hailCalibrationStatus: "Kalibrierungsstatus",
      hailCalibrationSource: "Quelle der Kalibrierung",
      hailCalibrationDate: "Stand der Kalibrierung",
    },
  },
  en: {
    sheet: "Parameter history",
    title: "Portfolio parameter changes",
    headings: [
      "Time",
      "Editor",
      "Parameter",
      "Before",
      "After",
      "Calibration status",
      "Calibration source",
    ],
    status: {
      placeholder: "Placeholder",
      own: "Own values",
      calibrated: "Calibrated",
    },
    fields: {
      hailCalibrationStatus: "Calibration status",
      hailCalibrationSource: "Calibration source",
      hailCalibrationDate: "Calibration date",
    },
  },
  fr: {
    sheet: "Historique des paramètres",
    title: "Modifications des paramètres du portefeuille",
    headings: [
      "Date et heure",
      "Initiales",
      "Paramètre",
      "Avant",
      "Après",
      "Statut de calibrage",
      "Source du calibrage",
    ],
    status: {
      placeholder: "Valeurs provisoires",
      own: "Valeurs propres",
      calibrated: "Calibré",
    },
    fields: {
      hailCalibrationStatus: "Statut de calibrage",
      hailCalibrationSource: "Source du calibrage",
      hailCalibrationDate: "Date du calibrage",
    },
  },
} as const;

export function parameterLogLabels(
  locale: ExportLocale = "en",
): (typeof PARAMETER_LOG_LABELS)["de"] {
  return PARAMETER_LOG_LABELS[locale] as (typeof PARAMETER_LOG_LABELS)["de"];
}

/**
 * The parameter change log as table rows, one per changed parameter. The
 * first cell is the ISO timestamp, as in `historyCells`.
 */
export function parameterLogRows(
  locale: ExportLocale,
  log: readonly ParameterLogEntry[] | undefined,
): string[][] {
  const L = parameterLogLabels(locale);
  const intl = { de: "de-DE", en: "en-GB", fr: "fr-FR" }[locale];
  const text = (key: string, v: ParameterChange["before"]): string =>
    typeof v === "number"
      ? new Intl.NumberFormat(intl, { maximumFractionDigits: 6 }).format(v)
      : typeof v === "boolean"
        ? v
          ? "true"
          : "false"
        : key === "hailCalibrationStatus"
          ? (L.status[v as keyof typeof L.status] ?? v ?? "")
          : key === "hailCalibrationDate"
            ? reportDate(v, locale)
            : (v ?? "");
  return (log ?? []).flatMap((entry) =>
    entry.changes.map((change) => [
      entry.at,
      entry.editor ?? "",
      L.fields[change.key as keyof typeof L.fields] ?? change.key,
      text(change.key, change.before),
      text(change.key, change.after),
      L.status[entry.calibrationStatus],
      [entry.calibrationSource, reportDate(entry.calibrationDate, locale)]
        .filter(Boolean)
        .join(", "),
    ]),
  );
}
