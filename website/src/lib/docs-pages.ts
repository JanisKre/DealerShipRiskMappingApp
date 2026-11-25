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
          en: "From installation to the first exported portfolio in six steps.",
          de: "In sechs Schritten von der Installation zum ersten exportierten Portfolio.",
          fr: "De l’installation au premier portefeuille exporté en six étapes.",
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
        slug: "glossary",
        title: { en: "Glossary", de: "Glossar", fr: "Glossaire" },
        blurb: {
          en: "LLM, MCP, orthophoto, EAL and other terms without jargon.",
          de: "LLM, MCP, Orthophoto, EAL und weitere Begriffe ohne Fachjargon.",
          fr: "LLM, MCP, orthophoto, EAL et d’autres termes sans jargon.",
        },
      },
      {
        slug: "import-format",
        title: { en: "Import format", de: "Importformat", fr: "Format d’import" },
        blurb: {
          en: "Supported files, recognised columns and sample datasets to try the app.",
          de: "Unterstützte Dateien, erkannte Spalten und Beispieldatensätze zum Ausprobieren.",
          fr: "Fichiers pris en charge, colonnes reconnues et jeux de données d’exemple pour essayer.",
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
          en: "The vehicle detection model and what happens without it.",
          de: "Das Modell zur Fahrzeugerkennung und was ohne es passiert.",
          fr: "Le modèle de détection des véhicules et ce qui se passe sans lui.",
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
          en: "Hail score sources, the EAL formula and its limitations.",
          de: "Quellen des Hagel-Scores, die EAL-Formel und ihre Grenzen.",
          fr: "Sources du score grêle, la formule de l’EAL et ses limites.",
        },
      },
      {
        slug: "ai-memo",
        title: { en: "AI memo & chat", de: "KI-Memo & Chat", fr: "Note IA & chat" },
        blurb: {
          en: "Providers for memos, chat and dashboards, and how API keys are stored.",
          de: "Anbieter für Memos, Chat und Dashboards und wie API-Keys gespeichert werden.",
          fr: "Fournisseurs pour les notes, le chat et les tableaux de bord, et stockage des clés API.",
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
    label: { en: "Development", de: "Entwicklung", fr: "Développement" },
    pages: [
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
