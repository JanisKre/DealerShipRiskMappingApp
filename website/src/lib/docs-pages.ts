/**
 * Documentation pages, grouped and in reading order. Each slug is served from
 * its own HTML entry at docs/<slug>/index.html (see vite.config.ts), so keep
 * this list and those files in sync. Titles and blurbs are given per language
 * (en, de, fr); the HTML entries use the English ones. No imports:
 * vite.config.ts reads this file too.
 */
export const DOC_GROUPS = [
  {
    id: "getting-started",
    label: { en: "Getting started", de: "Erste Schritte", fr: "Premiers pas" },
    pages: [
      {
        slug: "installation",
        title: { en: "Installation", de: "Installation", fr: "Installation" },
        blurb: {
          en: "Installers for macOS and Windows, opening an unsigned build, and updates.",
          de: "Installer für macOS und Windows, unsignierte Builds öffnen und Updates.",
          fr: "Installateurs pour macOS et Windows, ouverture d’une version non signée et mises à jour.",
        },
      },
      {
        slug: "quick-start",
        title: { en: "Quick start", de: "Schnellstart", fr: "Démarrage rapide" },
        blurb: {
          en: "From installation to the first shared report in six steps.",
          de: "In sechs Schritten von der Installation zum ersten weitergegebenen Bericht.",
          fr: "De l’installation au premier rapport partagé en six étapes.",
        },
      },
      {
        slug: "import-format",
        title: { en: "Import format", de: "Importformat", fr: "Format d’import" },
        blurb: {
          en: "Supported files, recognised columns, the preview and sample datasets to try the app.",
          de: "Unterstützte Dateien, erkannte Spalten, die Vorschau und Beispieldatensätze zum Ausprobieren.",
          fr: "Fichiers pris en charge, colonnes reconnues, l’aperçu et des jeux de données d’exemple pour essayer.",
        },
      },
      {
        slug: "settings",
        title: { en: "Settings explained", de: "Einstellungen erklärt", fr: "Réglages expliqués" },
        blurb: {
          en: "What every setting does, when to change it and what it sends.",
          de: "Was jede Einstellung bewirkt, wann man sie ändert und was sie sendet.",
          fr: "Ce que fait chaque réglage, quand le modifier et ce qu’il envoie.",
        },
      },
      {
        slug: "troubleshooting",
        title: {
          en: "Troubleshooting and FAQ",
          de: "Problemlösung und FAQ",
          fr: "Dépannage et FAQ",
        },
        blurb: {
          en: "Address not found, no vehicles, odd figures, no connection: what it means and what to do.",
          de: "Adresse nicht gefunden, keine Fahrzeuge, auffällige Zahlen, keine Verbindung: was es heißt und was hilft.",
          fr: "Adresse introuvable, aucun véhicule, chiffres surprenants, pas de connexion : ce que cela signifie et que faire.",
        },
      },
      {
        slug: "glossary",
        title: { en: "Glossary", de: "Glossar", fr: "Glossaire" },
        blurb: {
          en: "LLM, MCP, orthophoto, EAL and other terms without jargon.",
          de: "LLM, MCP, Orthophoto, EAL und weitere Begriffe ohne Fachjargon.",
          fr: "LLM, MCP, orthophoto, EAL et d’autres termes sans jargon.",
        },
      },
    ],
  },
  {
    id: "portfolio",
    label: {
      en: "Working with a portfolio",
      de: "Mit dem Portfolio arbeiten",
      fr: "Travailler avec un portefeuille",
    },
    pages: [
      {
        slug: "map",
        title: {
          en: "Map and locations",
          de: "Karte und Standorte",
          fr: "Carte et sites",
        },
        blurb: {
          en: "The window, the location list, markers, legend, layers, search and shortcuts.",
          de: "Das Fenster, die Standortliste, Marker, Legende, Ebenen, Suche und Tastenkürzel.",
          fr: "La fenêtre, la liste des sites, les marqueurs, la légende, les couches, la recherche et les raccourcis.",
        },
      },
      {
        slug: "site-detail",
        title: {
          en: "A site in detail",
          de: "Ein Standort im Detail",
          fr: "Un site en détail",
        },
        blurb: {
          en: "Every tab and number of the site view, and how to correct a vehicle count.",
          de: "Jeder Reiter und jede Zahl der Standortansicht, und wie du eine Fahrzeugzahl korrigierst.",
          fr: "Chaque onglet et chaque chiffre de la vue d’un site, et comment corriger un nombre de véhicules.",
        },
      },
      {
        slug: "boundaries",
        title: { en: "Lot boundaries", de: "Grundstücksgrenzen", fr: "Limites de terrain" },
        blurb: {
          en: "How the app finds a lot, what the confidence means and how to confirm or correct it.",
          de: "Wie die App ein Gelände findet, was die Sicherheit bedeutet und wie du bestätigst oder korrigierst.",
          fr: "Comment l’application trouve un terrain, ce que signifie la confiance et comment confirmer ou corriger.",
        },
      },
      {
        slug: "review",
        title: { en: "Review and status", de: "Prüfen und Status", fr: "Vérification et statut" },
        blurb: {
          en: "The review queue, review status, contract data, history and work on many sites.",
          de: "Prüfliste, Prüfstatus, Vertragsdaten, Verlauf und die Arbeit an vielen Standorten.",
          fr: "File de vérification, statut d’examen, données de contrat, historique et travail sur de nombreux sites.",
        },
      },
      {
        slug: "dashboard",
        title: {
          en: "Dashboard",
          de: "Dashboard",
          fr: "Tableau de bord",
        },
        blurb: {
          en: "Every tile and warning, filters, what counts towards the totals, your own dashboards.",
          de: "Jede Kachel und Warnung, Filter, was in die Summen eingeht, eigene Dashboards.",
          fr: "Chaque tuile et avertissement, les filtres, ce qui entre dans les totaux, vos propres tableaux de bord.",
        },
      },
      {
        slug: "parameters",
        title: {
          en: "Parameters",
          de: "Parameter",
          fr: "Paramètres",
        },
        blurb: {
          en: "What each parameter does, its default, what is recalculated and what to leave alone.",
          de: "Was jeder Parameter bewirkt, seine Vorgabe, was neu gerechnet wird und was du besser lässt.",
          fr: "Ce que fait chaque paramètre, sa valeur par défaut, ce qui est recalculé et ce qu’il vaut mieux ne pas toucher.",
        },
      },
      {
        slug: "reports",
        title: { en: "Reports and exports", de: "Berichte und Exporte", fr: "Rapports et exports" },
        blurb: {
          en: "PDF, Excel, CSV and site reports, the renewal update and the comparison of two states.",
          de: "PDF, Excel, CSV und Standortberichte, die Aktualisierung zur Erneuerung und der Vergleich zweier Stände.",
          fr: "PDF, Excel, CSV et rapports de site, la mise à jour au renouvellement et la comparaison de deux états.",
        },
      },
    ],
  },
  {
    id: "how-it-works",
    label: { en: "How it works", de: "So funktioniert’s", fr: "Fonctionnement" },
    pages: [
      {
        slug: "imagery",
        title: { en: "Aerial imagery", de: "Luftbilder", fr: "Imagerie aérienne" },
        blurb: {
          en: "Automatic versus Esri, what resolution means and how much it costs in counted vehicles.",
          de: "Automatisch oder Esri, was Auflösung bedeutet und wie viele gezählte Fahrzeuge sie kostet.",
          fr: "Automatique ou Esri, ce que signifie la résolution et combien de véhicules comptés elle coûte.",
        },
      },
      {
        slug: "detection-model",
        title: {
          en: "Vehicle detection",
          de: "Fahrzeugerkennung",
          fr: "Détection des véhicules",
        },
        blurb: {
          en: "How the app counts vehicles, how accurate the count is and what happens without the model.",
          de: "Wie die App Fahrzeuge zählt, wie genau die Zählung ist und was ohne das Modell passiert.",
          fr: "Comment l’application compte les véhicules, la précision du comptage et ce qui se passe sans le modèle.",
        },
      },
      {
        slug: "stock-over-time",
        title: {
          en: "Stock over time",
          de: "Bestand über die Zeit",
          fr: "Stock dans le temps",
        },
        blurb: {
          en: "The image series: vehicle counts on every archived image of a site and how to read them.",
          de: "Die Bildreihe: Fahrzeugzählungen auf jedem archivierten Bild eines Standorts und wie man sie liest.",
          fr: "La série d’images : comptages sur chaque image archivée d’un site et comment les lire.",
        },
      },
      {
        slug: "hail-model",
        title: {
          en: "Hail risk scoring",
          de: "Hagelrisiko-Bewertung",
          fr: "Évaluation du risque de grêle",
        },
        blurb: {
          en: "Hail zones, the EAL formula with its defaults, calibration status, gross and net.",
          de: "Hagelzonen, die EAL-Formel mit ihren Vorgaben, Kalibrierungsstatus, brutto und netto.",
          fr: "Zones de grêle, formule de l’EAL et valeurs par défaut, statut de calibrage, brut et net.",
        },
      },
      {
        slug: "traceability",
        title: {
          en: "Worked example and audit trail",
          de: "Rechenbeispiel und Nachvollziehbarkeit",
          fr: "Exemple de calcul et traçabilité",
        },
        blurb: {
          en: "One site calculated by hand, sources and versions, uncertainty, and how to cite a figure.",
          de: "Ein Standort von Hand nachgerechnet, Quellen und Versionen, Unsicherheit und wie du eine Zahl zitierst.",
          fr: "Un site calculé à la main, sources et versions, incertitude, et comment citer un chiffre.",
        },
      },
      {
        slug: "hail-scenarios",
        title: {
          en: "Accumulations and hail scenarios",
          de: "Kumulationen und Hagelszenarien",
          fr: "Cumuls et scénarios de grêle",
        },
        blurb: {
          en: "Accumulations, loss scenario and capacity, and storms played over the portfolio.",
          de: "Kumulationen, Schadenszenario und Kapazität sowie Unwetter, die über das Portfolio ziehen.",
          fr: "Cumuls, scénario de sinistre et capacité, et orages joués sur le portefeuille.",
        },
      },
      {
        slug: "ai-memo",
        title: { en: "AI features", de: "KI-Funktionen", fr: "Fonctions IA" },
        blurb: {
          en: "What the optional AI features do, what each one sends and how you keep control.",
          de: "Was die optionalen KI-Funktionen tun, was jede sendet und wie du die Kontrolle behältst.",
          fr: "Ce que font les fonctions IA facultatives, ce que chacune envoie et comment garder le contrôle.",
        },
      },
      {
        slug: "privacy",
        title: {
          en: "Privacy & data",
          de: "Datenschutz & Daten",
          fr: "Confidentialité & données",
        },
        blurb: {
          en: "What stays on your machine and which services are contacted.",
          de: "Was auf deinem Rechner bleibt und welche Dienste kontaktiert werden.",
          fr: "Ce qui reste sur votre machine et quels services sont contactés.",
        },
      },
    ],
  },
  {
    id: "development",
    label: {
      en: "IT and development",
      de: "IT und Entwicklung",
      fr: "Informatique et développement",
    },
    pages: [
      {
        slug: "it-admin",
        title: {
          en: "IT rollout and policy",
          de: "IT-Verteilung und Richtlinie",
          fr: "Déploiement et politique informatique",
        },
        blurb: {
          en: "Installers for central rollout, the policy file, proxy and where the data lies.",
          de: "Installer für die zentrale Verteilung, die Richtliniendatei, Proxy und wo die Daten liegen.",
          fr: "Installateurs pour un déploiement centralisé, fichier de politique, proxy et emplacement des données.",
        },
      },
      {
        slug: "build",
        title: {
          en: "Build from source",
          de: "Aus dem Quellcode bauen",
          fr: "Compiler depuis les sources",
        },
        blurb: {
          en: "Clone, rebuild native modules and create an installer.",
          de: "Klonen, native Module neu bauen und einen Installer erstellen.",
          fr: "Cloner, recompiler les modules natifs et créer un installateur.",
        },
      },
      {
        slug: "further-reading",
        title: {
          en: "Further reading",
          de: "Weiterführende Doku",
          fr: "Pour aller plus loin",
        },
        blurb: {
          en: "Architecture, risk model and policies in the repository.",
          de: "Architektur, Risikomodell und Richtlinien im Repository.",
          fr: "Architecture, modèle de risque et politiques dans le dépôt.",
        },
      },
    ],
  },
] as const;

export type DocGroup = (typeof DOC_GROUPS)[number];
export type DocPage = DocGroup["pages"][number];
export type DocSlug = DocPage["slug"];

/** All pages in reading order, each with the label of its group. */
export const DOC_PAGES: readonly (DocPage & { group: DocGroup["label"] })[] =
  DOC_GROUPS.flatMap((g) => g.pages.map((p) => ({ ...p, group: g.label })));

export function isDocSlug(value: unknown): value is DocSlug {
  return DOC_PAGES.some((p) => p.slug === value);
}
