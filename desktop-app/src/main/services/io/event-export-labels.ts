import type { HailEventSource } from "@shared/hail-events";
import type { EventReality, EventRowRemark } from "@shared/event-export";
import type { RadarHailClass } from "@shared/radar-hail";
import type { ExportLocale } from "./export-content";

/**
 * Texts of the hail event and as-if history files. Columns that the other
 * exports also have (address, contract number, …) use their headings.
 */

interface EventExportLabels {
  sheet: string;
  notesSheet: string;
  dialog: string;
  asIfDialog: string;
  /** What the event is; the first line of every file. */
  status: string;
  reality: Record<EventReality, string>;
  /** Short form, repeated in every row so a copied row keeps it. */
  realityShort: Record<EventReality, string>;
  /** Added to the file name of everything that is not a real event. */
  fileMark: Record<EventReality, string>;
  event: string;
  date: string;
  untimed: string;
  timeZone: string;
  source: string;
  sourceNames: Record<HailEventSource, string>;
  method: string;
  methodText: Record<HailEventSource, string>;
  dataVersion: string;
  confidence: string;
  strongest: string;
  radius: string;
  shift: string;
  shiftNone: string;
  /** One part of the shift: a distance and where to. */
  shiftPart: Record<
    "east" | "west" | "north" | "south",
    (km: string) => string
  >;
  scope: string;
  scopeExisting: string;
  scopeAll: string;
  leftOut: string;
  sitesReached: string;
  sitesReachedValue: (reached: string, checked: string) => string;
  portfolio: string;
  model: string;
  created: string;
  damageRates: string;
  classes: Record<RadarHailClass, string>;
  columns: {
    rank: string;
    eventStatus: string;
    postcode: string;
    business: string;
    hailClass: string;
    distance: string;
    localTime: string;
    damageRate: string;
    gross: string;
    net: string;
    deductibleText: string;
    remarks: string;
  };
  existing: string;
  newBusiness: string;
  remarks: Record<EventRowRemark, string>;
  total: string;
  notesTitle: string;
  notes: string[];
  deductibleTextNote: (rows: string) => string;
  sourceNotes: Record<HailEventSource, string[]>;
  searchedNote: (tracks: string) => string;
  movedNote: string;
  asIf: {
    sheet: string;
    yearsSheet: string;
    status: string;
    statusValue: string;
    checked: string;
    checkedValue: (days: string, hitDays: string) => string;
    appliedTo: string;
    appliedToValue: (sites: string, exposure: string) => string;
    day: string;
    year: string;
    daysChecked: string;
    hitDays: string;
    sitesHit: string;
    exposure: string;
    loss: string;
    largest: string;
    notes: string[];
  };
}

const LABELS: Record<ExportLocale, EventExportLabels> = {
  de: {
    sheet: "Hagelereignis",
    notesSheet: "Einordnung und Grenzen",
    dialog: "Getroffene Standorte exportieren",
    asIfDialog: "As-if-Historie exportieren",
    status: "Art des Ereignisses",
    reality: {
      real: "Reales Ereignis (aus Radardaten abgeleitet; Radar zeigt, wo Hagel wahrscheinlich war, nicht ob ein Schaden entstand)",
      imported:
        "Importierter Fußabdruck – Herkunft und Echtheit nicht von der App geprüft",
      simulation:
        "SIMULATION – künstlich erzeugtes Hagelunwetter, kein reales Ereignis",
      drawn:
        "SIMULATION – in der Karte gezeichnetes Hagelunwetter, kein reales Ereignis",
      moved:
        "HYPOTHETISCH – Hagelunwetter in der Karte verschoben, so nicht eingetreten",
    },
    realityShort: {
      real: "Real (Radar)",
      imported: "Import (ungeprüft)",
      simulation: "SIMULATION",
      drawn: "SIMULATION (gezeichnet)",
      moved: "HYPOTHETISCH (verschoben)",
    },
    fileMark: {
      real: "",
      imported: "Import",
      simulation: "SIMULATION",
      drawn: "SIMULATION",
      moved: "HYPOTHETISCH",
    },
    event: "Ereignis",
    date: "Zeitraum (Ortszeit)",
    untimed: "ohne Zeitangabe (statischer Fußabdruck)",
    timeZone: "Zeitzone",
    source: "Quelle",
    sourceNames: {
      radar:
        "Deutscher Wetterdienst (DWD), Radar-Zellverfolgung KONRAD3D, lokales Archiv",
      radklim:
        "Deutscher Wetterdienst (DWD), Radarklimatologie RADKLIM YW 2017.002",
      import: "Importierte GeoJSON-Datei",
      simulation: "Generator für Hagelunwetter der App (synthetisch)",
      drawn: "In der Karte gezeichnetes Hagelunwetter (synthetisch)",
    },
    method: "Methode",
    methodText: {
      radar:
        "Hagelzellen in 5-Minuten-Schritten, zu Zügen verbunden; Umriss = ganze Unwetterzelle",
      radklim:
        "Stellvertreter für Hagel: Kerne mit starkem Niederschlag in 5-Minuten-Schritten auf einem 1-km-Raster; Klasse nach dem Höchstwert des Kerns",
      import:
        "Polygone wie geliefert; Klasse aus der Hagelklasse oder Korngröße der Datei, sonst Hagel",
      simulation:
        "Zellen in 5-Minuten-Schritten entlang einer Zugrichtung, mit typischen Größen und Geschwindigkeiten",
      drawn:
        "Zellen in 5-Minuten-Schritten entlang der gezeichneten Linie, mit typischen Größen",
    },
    dataVersion: "Datenstand",
    confidence: "Konfidenz der Ereignisdaten",
    strongest: "Stärkste Hagelklasse",
    radius: "Wirkradius um den Zellumriss (km)",
    shift: "Verschiebung",
    shiftNone: "keine",
    shiftPart: {
      east: (km) => `${km} km nach Osten`,
      west: (km) => `${km} km nach Westen`,
      north: (km) => `${km} km nach Norden`,
      south: (km) => `${km} km nach Süden`,
    },
    scope: "Gezählte Standorte",
    scopeExisting: "nur Bestandsgeschäft",
    scopeAll: "Bestands- und Neugeschäft (je Zeile gekennzeichnet)",
    leftOut: "Erreichtes Neugeschäft, nicht gezählt",
    sitesReached: "Getroffene Standorte",
    sitesReachedValue: (reached, checked) => `${reached} von ${checked}`,
    portfolio: "Portfolio",
    model: "Modellversion",
    created: "Datei erstellt",
    damageRates: "Schadensätze (Anteil am Exposure)",
    classes: {
      large: "Großhagel",
      hail: "Hagel",
      mixed: "Regen-Hagel-Gemisch",
    },
    columns: {
      rank: "Rang",
      eventStatus: "Art des Ereignisses",
      postcode: "PLZ (Deutschland)",
      business: "Geschäft",
      hailClass: "Hagelklasse",
      distance: "Abstand zur Zelle (km)",
      localTime: "Erreicht um (Ortszeit)",
      damageRate: "Schadensatz",
      gross: "Stresstest-Schaden brutto (EUR)",
      net: "Stresstest-Schaden netto (EUR)",
      deductibleText: "Selbstbehalt laut Datei (nicht gerechnet)",
      remarks: "Hinweise",
    },
    existing: "Bestand",
    newBusiness: "Neugeschäft",
    remarks: {
      newBusiness: "Neugeschäft",
      declined: "Prüfstatus: abgelehnt",
      notAnalyzed: "nicht analysiert, kein Exposure",
      noVehicleCount: "keine Fahrzeugzahl",
      deductibleText:
        "Netto ohne den in der Datei genannten Selbstbehalt gerechnet",
    },
    total: "Summe",
    notesTitle: "Einordnung und Grenzen",
    notes: [
      "Stresstest-Schätzung, kein gemeldeter oder beobachteter Schaden, keine Reserve, kein PML eines Katastrophenmodells und nicht Teil der Hagel-EAL. Eine Wiederkehrperiode folgt daraus nicht.",
      "Screening zur Unterstützung – keine technische, rechtliche oder versicherungsbezogene Entscheidung.",
      "Bestand, Werte und Vertragsdaten von heute, nicht vom Tag des Ereignisses; die Fahrzeugzahl stammt vom angegebenen Bilddatum.",
      "Brutto = Exposure × Schadensatz der stärksten Hagelklasse innerhalb des Wirkradius. Korngröße am Standort, Dauer und Hagelschutz sind nicht modelliert.",
      "Netto je Standort = min(max(brutto − Selbstbehalt, 0), Höchstentschädigung), je Schadenereignis. Ohne beide Vertragswerte ist netto gleich brutto. Nicht enthalten: Selbstbehalt je Fahrzeug, Jahreshöchstleistung, bereits verbrauchte Deckung, Rückversicherung.",
      "Abstand = kürzeste Entfernung vom Standort zum Zellumriss; 0 = Zelle über dem Standort. Ein Treffer belegt keinen Hagel auf der Betriebsfläche.",
    ],
    deductibleTextNote: (rows) =>
      `Bei ${rows} Zeile(n) nennt die Datei einen Selbstbehalt, mit dem die App nicht rechnen kann. Ihr Netto-Schaden und die Netto-Summe berücksichtigen ihn nicht und sind insoweit zu hoch.`,
    sourceNotes: {
      radar: [
        "Der Umriss ist die ganze Unwetterzelle; Hagel fällt nur in einem Teil davon.",
        "Das Archiv enthält nur Radarschritte, die die App abgerufen hat, solange der DWD sie bereitstellte (48 Stunden).",
      ],
      radklim: [
        "RADKLIM misst Niederschlag: Ein starker Kern zeigt ein schweres Gewitter, keinen nachgewiesenen Hagel. Starkregen ohne Hagel kann mitzählen, Hagel in schwächeren Kernen fehlt.",
        "Die Schwellen sind eine Festlegung der App, kein geprüftes Hagelverfahren.",
      ],
      import: [
        "Vom Nutzer geliefert und nicht von der App geprüft; Quelle und Lizenz verantwortet der Nutzer. Zeiten ohne Zeitzone sind als UTC gelesen.",
      ],
      simulation: [
        "Synthetisch: Größe, Geschwindigkeit, Klassen, Datum und Uhrzeit sind angenommen, keine Beobachtung und keine Hagelklimatologie.",
      ],
      drawn: [
        "Synthetisch: Zugbahn, Größe, Klassen, Datum und Uhrzeit sind angenommen, keine Beobachtung und keine Hagelklimatologie.",
      ],
    },
    searchedNote: (tracks) =>
      `Ungünstigste von ${tracks} geraden Zugbahnen durch die Standorte: eine Suche, kein bewiesenes Maximum.`,
    movedNote:
      "Das Ereignis wurde in der Karte verschoben. Datum und Quelle gehören zum ursprünglichen Ereignis, die Treffer nicht.",
    asIf: {
      sheet: "As-if-Historie",
      yearsSheet: "Jahre",
      status: "Art der Auswertung",
      statusValue:
        "AS-IF – geladene Unwettertage auf den heutigen Bestand angewendet, keine eingetretenen Schäden; nur geladene Tage, keine Wiederkehrperiode",
      checked: "Geprüfte Unwettertage",
      checkedValue: (days, hitDays) => `${days}, davon ${hitDays} mit Treffer`,
      appliedTo: "Angewendet auf",
      appliedToValue: (sites, exposure) =>
        `${sites} Standorte, Exposure heute ${exposure}`,
      day: "Unwettertag (UTC)",
      year: "Jahr",
      daysChecked: "Geprüfte Tage",
      hitDays: "Tage mit Treffer",
      sitesHit: "Getroffene Standorte",
      exposure: "Getroffenes Exposure (EUR)",
      loss: "Stresstest-Schaden brutto (EUR)",
      largest: "Größte Schäden (höchstens 10 Standorte)",
      notes: [
        "Nur geladene Tage sind geprüft. Ein Jahr ohne geladenen Tag ist nicht geprüft, das heißt nicht schadenfrei.",
        "Die geladenen Tage sind ausgewählt, keine Zufallsstichprobe: Jahresmittel, Wiederkehrperiode, OEP/AEP und PML lassen sich daraus nicht ableiten.",
        "Heutige Standorte, Fahrzeugzahlen und Werte auf vergangene Tage angewendet; was damals auf den Plätzen stand, ist nicht bekannt. Gezählt sind alle analysierten Standorte der Kachel, auch Neugeschäft und abgelehnte.",
        "Schaden = Exposure × Schadensatz der stärksten Klasse des Tages, einmal je Standort und Tag, brutto ohne Selbstbehalt und Höchstentschädigung.",
        "Historische Tage (RADKLIM) sind ein Niederschlags-Stellvertreter für Hagel, kein beobachteter Hagel. Importierte Fußabdrücke sind nicht von der App geprüft.",
        "Stresstest: nicht die Hagel-EAL, kein PML eines Katastrophenmodells und keine technische, rechtliche oder versicherungsbezogene Entscheidung.",
      ],
    },
  },
  en: {
    sheet: "Hail event",
    notesSheet: "Qualification and limitations",
    dialog: "Export the locations reached",
    asIfDialog: "Export the as-if history",
    status: "Kind of event",
    reality: {
      real: "Real event (derived from radar data; radar shows where hail was likely, not whether damage occurred)",
      imported:
        "Imported footprint – origin and authenticity not checked by the app",
      simulation: "SIMULATION – generated hailstorm, not a real event",
      drawn: "SIMULATION – hailstorm drawn on the map, not a real event",
      moved:
        "HYPOTHETICAL – hailstorm moved on the map, did not happen like this",
    },
    realityShort: {
      real: "Real (radar)",
      imported: "Import (not checked)",
      simulation: "SIMULATION",
      drawn: "SIMULATION (drawn)",
      moved: "HYPOTHETICAL (moved)",
    },
    fileMark: {
      real: "",
      imported: "import",
      simulation: "SIMULATION",
      drawn: "SIMULATION",
      moved: "HYPOTHETICAL",
    },
    event: "Event",
    date: "Period (local time)",
    untimed: "no times given (static footprint)",
    timeZone: "Time zone",
    source: "Source",
    sourceNames: {
      radar:
        "Deutscher Wetterdienst (DWD), KONRAD3D radar cell tracking, local archive",
      radklim:
        "Deutscher Wetterdienst (DWD), radar climatology RADKLIM YW 2017.002",
      import: "Imported GeoJSON file",
      simulation: "The app's hailstorm generator (synthetic)",
      drawn: "Hailstorm drawn on the map (synthetic)",
    },
    method: "Method",
    methodText: {
      radar:
        "Hail cells in 5-minute steps, linked into tracks; the outline is the whole storm cell",
      radklim:
        "Proxy for hail: cores of intense precipitation in 5-minute steps on a 1 km grid; class from the core's maximum",
      import:
        "Polygons as supplied; class from the file's hail class or hail size, else hail",
      simulation:
        "Cells in 5-minute steps along a direction of motion, with typical sizes and speeds",
      drawn: "Cells in 5-minute steps along the drawn line, with typical sizes",
    },
    dataVersion: "Data version",
    confidence: "Confidence of the event data",
    strongest: "Strongest hail class",
    radius: "Reach around the cell outline (km)",
    shift: "Shift",
    shiftNone: "none",
    shiftPart: {
      east: (km) => `${km} km east`,
      west: (km) => `${km} km west`,
      north: (km) => `${km} km north`,
      south: (km) => `${km} km south`,
    },
    scope: "Locations counted",
    scopeExisting: "existing business only",
    scopeAll: "existing and new business (marked per row)",
    leftOut: "New business reached, not counted",
    sitesReached: "Locations reached",
    sitesReachedValue: (reached, checked) => `${reached} of ${checked}`,
    portfolio: "Portfolio",
    model: "Model version",
    created: "File created",
    damageRates: "Damage rates (share of the exposure)",
    classes: { large: "Large hail", hail: "Hail", mixed: "Rain–hail mix" },
    columns: {
      rank: "Rank",
      eventStatus: "Kind of event",
      postcode: "Postcode (Germany)",
      business: "Business",
      hailClass: "Hail class",
      distance: "Distance to the cell (km)",
      localTime: "Reached at (local time)",
      damageRate: "Damage rate",
      gross: "Stress-test loss gross (EUR)",
      net: "Stress-test loss net (EUR)",
      deductibleText: "Deductible as stated in the file (not calculated)",
      remarks: "Remarks",
    },
    existing: "Existing business",
    newBusiness: "New business",
    remarks: {
      newBusiness: "new business",
      declined: "review status: declined",
      notAnalyzed: "not analyzed, no exposure",
      noVehicleCount: "no vehicle count",
      deductibleText: "net figure ignores the deductible stated in the file",
    },
    total: "Total",
    notesTitle: "Qualification and limitations",
    notes: [
      "Stress-test estimate, not a reported or observed loss, not a reserve, not a catastrophe-model PML and not part of the hail EAL. No return period follows from it.",
      "Screening support – not an engineering, legal or insurance decision.",
      "Today's stock, values and contract data, not those of the day of the event; the vehicle count is from the image date given.",
      "Gross = exposure × damage rate of the strongest hail class within the reach. Hail size at the location, duration and hail protection are not modelled.",
      "Net per location = min(max(gross − deductible, 0), maximum indemnity), per loss event. Without both terms, net equals gross. Not included: deductibles per vehicle, annual limits, cover already used, reinsurance.",
      "Distance = shortest distance from the location to the cell outline; 0 = cell over the location. A hit does not prove hail on the lot.",
    ],
    deductibleTextNote: (rows) =>
      `For ${rows} row(s) the file states a deductible the app cannot calculate with. Their net loss and the net total ignore it and are too high to that extent.`,
    sourceNotes: {
      radar: [
        "The outline is the whole storm cell; hail falls in part of it only.",
        "The archive holds only radar steps the app fetched while DWD still provided them (48 hours).",
      ],
      radklim: [
        "RADKLIM measures precipitation: an intense core marks a severe thunderstorm, not proven hail. Heavy rain without hail can count, hail in weaker cores is missed.",
        "The thresholds are an app convention, not a validated hail detection.",
      ],
      import: [
        "Supplied by the user and not checked by the app; source and licence are the user's responsibility. Times without a time zone are read as UTC.",
      ],
      simulation: [
        "Synthetic: size, speed, classes, date and time are assumed, not an observation and not a hail climatology.",
      ],
      drawn: [
        "Synthetic: track, size, classes, date and time are assumed, not an observation and not a hail climatology.",
      ],
    },
    searchedNote: (tracks) =>
      `Least favourable of ${tracks} straight tracks through the locations: a search, not a proven maximum.`,
    movedNote:
      "The event was moved on the map. Date and source belong to the original event, the locations reached do not.",
    asIf: {
      sheet: "As-if history",
      yearsSheet: "Years",
      status: "Kind of analysis",
      statusValue:
        "AS-IF – loaded storm days applied to today's portfolio, not losses that occurred; only loaded days, no return period",
      checked: "Storm days checked",
      checkedValue: (days, hitDays) =>
        `${days}, of which ${hitDays} with a hit`,
      appliedTo: "Applied to",
      appliedToValue: (sites, exposure) =>
        `${sites} locations, exposure today ${exposure}`,
      day: "Storm day (UTC)",
      year: "Year",
      daysChecked: "Days checked",
      hitDays: "Days with a hit",
      sitesHit: "Locations reached",
      exposure: "Exposure reached (EUR)",
      loss: "Stress-test loss gross (EUR)",
      largest: "Largest losses (at most 10 locations)",
      notes: [
        "Only loaded days are checked. A year without a loaded day is not checked, which does not mean loss-free.",
        "The loaded days are chosen, not a random sample: no annual mean, return period, OEP/AEP or PML can be derived from them.",
        "Today's locations, vehicle counts and values applied to past days; what stood on the lots then is not known. All analyzed locations of the tile count, new business and declined ones included.",
        "Loss = exposure × damage rate of the day's strongest class, once per location and day, gross of deductible and maximum indemnity.",
        "Historic days (RADKLIM) are a precipitation proxy for hail, not observed hail. Imported footprints are not checked by the app.",
        "Stress test: not the hail EAL, not a catastrophe-model PML and not an engineering, legal or insurance decision.",
      ],
    },
  },
  fr: {
    sheet: "Épisode de grêle",
    notesSheet: "Qualification et limites",
    dialog: "Exporter les sites touchés",
    asIfDialog: "Exporter l’historique as-if",
    status: "Nature de l’épisode",
    reality: {
      real: "Épisode réel (déduit de données radar ; le radar montre où la grêle était probable, pas si un dommage s’est produit)",
      imported:
        "Empreinte importée – origine et authenticité non vérifiées par l’application",
      simulation: "SIMULATION – orage de grêle généré, pas un épisode réel",
      drawn:
        "SIMULATION – orage de grêle dessiné sur la carte, pas un épisode réel",
      moved:
        "HYPOTHÉTIQUE – orage de grêle déplacé sur la carte, ne s’est pas produit ainsi",
    },
    realityShort: {
      real: "Réel (radar)",
      imported: "Import (non vérifié)",
      simulation: "SIMULATION",
      drawn: "SIMULATION (dessiné)",
      moved: "HYPOTHÉTIQUE (déplacé)",
    },
    fileMark: {
      real: "",
      imported: "import",
      simulation: "SIMULATION",
      drawn: "SIMULATION",
      moved: "HYPOTHÉTIQUE",
    },
    event: "Épisode",
    date: "Période (heure locale)",
    untimed: "sans indication d’heure (empreinte statique)",
    timeZone: "Fuseau horaire",
    source: "Source",
    sourceNames: {
      radar:
        "Deutscher Wetterdienst (DWD), suivi de cellules radar KONRAD3D, archive locale",
      radklim:
        "Deutscher Wetterdienst (DWD), climatologie radar RADKLIM YW 2017.002",
      import: "Fichier GeoJSON importé",
      simulation: "Générateur d’orages de grêle de l’application (synthétique)",
      drawn: "Orage de grêle dessiné sur la carte (synthétique)",
    },
    method: "Méthode",
    methodText: {
      radar:
        "Cellules de grêle par pas de 5 minutes, reliées en trajectoires ; le contour est toute la cellule orageuse",
      radklim:
        "Indicateur de grêle : noyaux de précipitations intenses par pas de 5 minutes sur une grille de 1 km ; classe selon le maximum du noyau",
      import:
        "Polygones tels que fournis ; classe selon la classe ou la taille de grêle du fichier, sinon grêle",
      simulation:
        "Cellules par pas de 5 minutes le long d’une direction, aux tailles et vitesses typiques",
      drawn:
        "Cellules par pas de 5 minutes le long de la ligne dessinée, aux tailles typiques",
    },
    dataVersion: "Version des données",
    confidence: "Confiance des données de l’épisode",
    strongest: "Classe de grêle la plus forte",
    radius: "Rayon d’effet autour du contour de la cellule (km)",
    shift: "Déplacement",
    shiftNone: "aucun",
    shiftPart: {
      east: (km) => `${km} km vers l’est`,
      west: (km) => `${km} km vers l’ouest`,
      north: (km) => `${km} km vers le nord`,
      south: (km) => `${km} km vers le sud`,
    },
    scope: "Sites comptés",
    scopeExisting: "portefeuille existant uniquement",
    scopeAll: "portefeuille existant et affaires nouvelles (indiqué par ligne)",
    leftOut: "Affaires nouvelles touchées, non comptées",
    sitesReached: "Sites touchés",
    sitesReachedValue: (reached, checked) => `${reached} sur ${checked}`,
    portfolio: "Portefeuille",
    model: "Version du modèle",
    created: "Fichier créé",
    damageRates: "Taux de dommage (part de l’exposition)",
    classes: {
      large: "Grosse grêle",
      hail: "Grêle",
      mixed: "Mélange pluie-grêle",
    },
    columns: {
      rank: "Rang",
      eventStatus: "Nature de l’épisode",
      postcode: "Code postal (Allemagne)",
      business: "Affaire",
      hailClass: "Classe de grêle",
      distance: "Distance à la cellule (km)",
      localTime: "Touché à (heure locale)",
      damageRate: "Taux de dommage",
      gross: "Perte du test de résistance brute (EUR)",
      net: "Perte du test de résistance nette (EUR)",
      deductibleText: "Franchise selon le fichier (non calculée)",
      remarks: "Remarques",
    },
    existing: "Existant",
    newBusiness: "Affaire nouvelle",
    remarks: {
      newBusiness: "affaire nouvelle",
      declined: "statut d’examen : refusé",
      notAnalyzed: "non analysé, sans exposition",
      noVehicleCount: "aucun nombre de véhicules",
      deductibleText:
        "le net ne tient pas compte de la franchise indiquée dans le fichier",
    },
    total: "Total",
    notesTitle: "Qualification et limites",
    notes: [
      "Estimation d’un test de résistance : ni sinistre déclaré ou observé, ni provision, ni PML d’un modèle de catastrophe, ni partie de l’EAL grêle. Aucune période de retour ne s’en déduit.",
      "Aide au criblage – pas une décision technique, juridique ou d’assurance.",
      "Stock, valeurs et données contractuelles d’aujourd’hui, pas du jour de l’épisode ; le nombre de véhicules provient de la date d’image indiquée.",
      "Brut = exposition × taux de dommage de la classe de grêle la plus forte dans le rayon d’effet. La taille des grêlons sur le site, la durée et la protection contre la grêle ne sont pas modélisées.",
      "Net par site = min(max(brut − franchise, 0), indemnité maximale), par sinistre. Sans ces deux termes, le net est égal au brut. Non inclus : franchise par véhicule, plafond annuel, garantie déjà consommée, réassurance.",
      "Distance = plus courte distance entre le site et le contour de la cellule ; 0 = cellule au-dessus du site. Un site touché ne prouve pas la grêle sur le terrain.",
    ],
    deductibleTextNote: (rows) =>
      `Pour ${rows} ligne(s), le fichier indique une franchise que l’application ne peut pas calculer. Leur perte nette et le total net n’en tiennent pas compte et sont d’autant trop élevés.`,
    sourceNotes: {
      radar: [
        "Le contour est toute la cellule orageuse ; la grêle ne tombe que dans une partie.",
        "L’archive ne contient que les pas radar que l’application a récupérés tant que le DWD les fournissait (48 heures).",
      ],
      radklim: [
        "RADKLIM mesure les précipitations : un noyau intense indique un orage violent, pas une grêle prouvée. Une forte pluie sans grêle peut compter, la grêle dans des noyaux plus faibles manque.",
        "Les seuils sont une convention de l’application, pas une détection de grêle validée.",
      ],
      import: [
        "Fourni par l’utilisateur et non vérifié par l’application ; la source et la licence relèvent de l’utilisateur. Les heures sans fuseau sont lues en UTC.",
      ],
      simulation: [
        "Synthétique : taille, vitesse, classes, date et heure sont supposées, ni observation ni climatologie de la grêle.",
      ],
      drawn: [
        "Synthétique : trajectoire, taille, classes, date et heure sont supposées, ni observation ni climatologie de la grêle.",
      ],
    },
    searchedNote: (tracks) =>
      `La plus défavorable de ${tracks} trajectoires droites par les sites : une recherche, pas un maximum prouvé.`,
    movedNote:
      "L’épisode a été déplacé sur la carte. La date et la source sont celles de l’épisode d’origine, pas les sites touchés.",
    asIf: {
      sheet: "Historique as-if",
      yearsSheet: "Années",
      status: "Nature de l’analyse",
      statusValue:
        "AS-IF – jours d’orage chargés appliqués au portefeuille d’aujourd’hui, pas des pertes survenues ; uniquement les jours chargés, aucune période de retour",
      checked: "Jours d’orage examinés",
      checkedValue: (days, hitDays) => `${days}, dont ${hitDays} avec impact`,
      appliedTo: "Appliqué à",
      appliedToValue: (sites, exposure) =>
        `${sites} sites, exposition actuelle ${exposure}`,
      day: "Jour d’orage (UTC)",
      year: "Année",
      daysChecked: "Jours examinés",
      hitDays: "Jours avec impact",
      sitesHit: "Sites touchés",
      exposure: "Exposition touchée (EUR)",
      loss: "Perte du test de résistance brute (EUR)",
      largest: "Pertes les plus élevées (10 sites au plus)",
      notes: [
        "Seuls les jours chargés sont examinés. Une année sans jour chargé n’est pas examinée, ce qui ne veut pas dire sans perte.",
        "Les jours chargés sont choisis, pas un échantillon aléatoire : ni moyenne annuelle, ni période de retour, ni OEP/AEP, ni PML ne s’en déduisent.",
        "Sites, nombres de véhicules et valeurs d’aujourd’hui appliqués à des jours passés ; ce qui se trouvait alors sur les terrains est inconnu. Tous les sites analysés de la tuile comptent, affaires nouvelles et sites refusés compris.",
        "Perte = exposition × taux de dommage de la classe la plus forte du jour, une fois par site et par jour, brute de franchise et d’indemnité maximale.",
        "Les jours historiques (RADKLIM) sont un indicateur de grêle fondé sur les précipitations, pas une grêle observée. Les empreintes importées ne sont pas vérifiées par l’application.",
        "Test de résistance : ni l’EAL grêle, ni un PML de modèle de catastrophe, ni une décision technique, juridique ou d’assurance.",
      ],
    },
  },
};

export function eventExportLabels(
  locale: ExportLocale = "en",
): EventExportLabels {
  return LABELS[locale];
}
