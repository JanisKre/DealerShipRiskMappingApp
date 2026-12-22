import { FileSpreadsheet, FileText } from "lucide-react";
import { A, Code, H2 } from "@/components/docs-blocks";
import { CodeBlock } from "@/components/code-block";
import { Button } from "@/components/ui/button";
import type { Lang, Localized } from "@/lib/i18n";
import { DATASET_REPO_URL, SAMPLE_DATASETS, sitePath } from "@/lib/site";

/**
 * The import format. The example headers are a selection of the aliases in
 * desktop-app/src/main/services/io/csv.service.ts; headers are compared
 * without case, spaces and punctuation there.
 */

const SAMPLE_CSV = `name,address,lat,lon,sum insured,deductible,contract number
Autohaus Beispiel Nord,"Musterstraße 1, 20095 Hamburg",,,1800000,5000,V-1001
Autohaus Beispiel Süd,"Beispielweg 5, 80331 München",48.137,11.575,2500000,,V-1002`;

type Field = { field: Localized; headers: string[]; note: Localized };

const FIELDS: Field[] = [
  {
    field: { en: "Name", de: "Name", fr: "Nom" },
    headers: ["name", "Autohaus"],
    note: {
      en: "Required. Rows without a name are skipped.",
      de: "Pflicht. Zeilen ohne Namen werden übersprungen.",
      fr: "Obligatoire. Les lignes sans nom sont ignorées.",
    },
  },
  {
    field: { en: "Address", de: "Adresse", fr: "Adresse" },
    headers: ["address", "Adresse", "street", "house number", "postcode", "PLZ", "city"],
    note: {
      en: "In one column or split into street, house number, postcode and town.",
      de: "In einer Spalte oder getrennt nach Straße, Hausnummer, Postleitzahl und Ort.",
      fr: "Dans une colonne ou séparée en rue, numéro, code postal et ville.",
    },
  },
  {
    field: { en: "Coordinates", de: "Koordinaten", fr: "Coordonnées" },
    headers: ["lat", "lon"],
    note: {
      en: "Optional. Empty values are looked up from the address.",
      de: "Optional. Leere Werte werden aus der Adresse ermittelt.",
      fr: "Facultatif. Les valeurs vides sont déterminées à partir de l’adresse.",
    },
  },
  {
    field: { en: "Sum insured", de: "Versicherungssumme", fr: "Somme assurée" },
    headers: ["value", "sum insured", "TIV", "VS", "Vers.-Summe", "Versicherungssumme", "Bestandswert", "somme assurée"],
    note: {
      en: "The declared value of the stock in EUR.",
      de: "Der deklarierte Wert des Bestands in EUR.",
      fr: "La valeur déclarée du stock en EUR.",
    },
  },
  {
    field: { en: "Value per vehicle", de: "Wert je Fahrzeug", fr: "Valeur par véhicule" },
    headers: ["vehicle value", "Fahrzeugwert", "Wert je Fahrzeug", "valeur par véhicule"],
    note: {
      en: "The site’s mean value per vehicle in EUR. Without it, the portfolio’s value applies.",
      de: "Der mittlere Wert je Fahrzeug am Standort in EUR. Ohne Angabe gilt der Wert des Portfolios.",
      fr: "La valeur moyenne par véhicule du site en EUR. Sans indication, celle du portefeuille s’applique.",
    },
  },
  {
    field: { en: "Declared vehicles", de: "Gemeldete Fahrzeuge", fr: "Véhicules déclarés" },
    headers: ["number of vehicles", "Anzahl Fahrzeuge", "Fahrzeugbestand", "nombre de véhicules"],
    note: {
      en: "Shown next to the count from the aerial image; it does not change the EAL.",
      de: "Steht neben der Zählung aus dem Luftbild und ändert die EAL nicht.",
      fr: "Affiché à côté du comptage sur la photo aérienne ; ne modifie pas l’EAL.",
    },
  },
  {
    field: {
      en: "Hail nets, roofing, parking deck",
      de: "Hagelnetz, Überdachung, Parkhaus",
      fr: "Filets anti-grêle, auvents, parking à étages",
    },
    headers: ["hail net", "Hagelnetz", "canopy", "Überdachung", "parking deck", "Parkhaus"],
    note: {
      en: "Yes or no (also x, 1, 0). Stored as answers to the site questions; other text is reported and left open.",
      de: "Ja oder nein (auch x, 1, 0). Wird als Antwort auf die Standort-Fragen gespeichert; anderer Text wird gemeldet und bleibt offen.",
      fr: "Oui ou non (aussi x, 1, 0). Enregistré comme réponse aux questions sur le site ; tout autre texte est signalé et reste ouvert.",
    },
  },
  {
    field: { en: "Maximum indemnity", de: "Höchstentschädigung", fr: "Indemnité maximale" },
    headers: ["limit", "maximum indemnity", "Höchstentschädigung", "plafond"],
    note: {
      en: "The cover limit of the site per loss event. A yearly limit is not assigned.",
      de: "Die Deckungsgrenze des Standorts je Schadenereignis. Eine Jahreshöchstentschädigung wird nicht zugeordnet.",
      fr: "Le plafond de garantie du site par sinistre. Un plafond annuel n’est pas attribué.",
    },
  },
  {
    field: { en: "Deductible", de: "Selbstbehalt", fr: "Franchise" },
    headers: ["deductible", "Selbstbehalt", "SB", "franchise"],
    note: {
      en: "Per loss event. A percentage such as “10%, at least €2,500” is kept as text and is not part of the net calculation.",
      de: "Je Schadenereignis. Eine Angabe in Prozent wie „10 %, min. 2.500 €“ bleibt als Text erhalten und geht nicht in die Netto-Rechnung ein.",
      fr: "Par sinistre. Un pourcentage comme « 10 %, min. 2 500 € » est conservé en texte et n’entre pas dans le calcul net.",
    },
  },
  {
    field: {
      en: "Contract number / site ID",
      de: "Vertragsnummer / Standort-ID",
      fr: "Numéro de contrat / ID du site",
    },
    headers: ["contract number", "policy number", "Vertragsnummer", "Standort-ID", "site ID"],
    note: {
      en: "Your own key. A renewal matches by it first.",
      de: "Dein eigener Schlüssel. Eine Erneuerung ordnet zuerst darüber zu.",
      fr: "Votre propre clé. Un renouvellement s’appuie d’abord sur elle.",
    },
  },
  {
    field: { en: "Business type", de: "Geschäftsart", fr: "Type d’activité" },
    headers: ["business type", "Geschäftsart", "status"],
    note: {
      en: "Existing or new business. Values such as “existing”, “Bestand”, “yes” or “new”, “Neu”, “no” are read; others are reported and left open.",
      de: "Bestands- oder Neugeschäft. Werte wie „Bestand“, „existing“, „ja“ oder „Neu“, „new“, „nein“ werden gelesen; andere werden gemeldet und bleiben offen.",
      fr: "Affaire existante ou nouvelle. Des valeurs comme « existant », « Bestand », « oui » ou « nouveau », « Neu », « non » sont lues ; les autres sont signalées et restent ouvertes.",
    },
  },
  {
    field: {
      en: "Group, sales partner, sub-portfolio",
      de: "Gruppe, Vertriebspartner, Teilportfolio",
      fr: "Groupe, partenaire commercial, sous-portefeuille",
    },
    headers: ["group", "Gruppe", "sales partner", "Vertriebspartner", "sub-portfolio", "Teilportfolio"],
    note: {
      en: "For filters, dashboards and exports.",
      de: "Für Filter, Dashboards und Exporte.",
      fr: "Pour les filtres, tableaux de bord et exports.",
    },
  },
  {
    field: { en: "Website", de: "Website", fr: "Site web" },
    headers: ["website"],
    note: { en: "Optional.", de: "Optional.", fr: "Facultatif." },
  },
];

const HEAD: Localized<[string, string, string]> = {
  en: ["Field", "Headers that are recognised, for example", "Note"],
  de: ["Feld", "Erkannte Überschriften, zum Beispiel", "Hinweis"],
  fr: ["Champ", "En-têtes reconnus, par exemple", "Remarque"],
};

function FieldTable({ lang }: { lang: Lang }): React.JSX.Element {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left">
          <tr>
            {HEAD[lang].map((h) => (
              <th key={h} className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {FIELDS.map((f) => (
            <tr key={f.field.en} className="align-top">
              <td className="px-3 py-2 font-medium">{f.field[lang]}</td>
              <td className="px-3 py-2">
                <span className="flex flex-wrap gap-1">
                  {f.headers.map((h) => (
                    <Code key={h}>{h}</Code>
                  ))}
                </span>
              </td>
              <td className="text-muted-foreground px-3 py-2">{f.note[lang]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const T: Localized<{
  files: string;
  columnsTitle: string;
  columns: string;
  rules: string[];
  previewTitle: string;
  preview: string[];
  renewalTitle: string;
  renewal: [string, string, string];
  samplesTitle: string;
  samples: [string, string, string];
  samplesNote: string;
  exampleTitle: string;
}> = {
  en: {
    files:
      "The app reads CSV, TSV and TXT files (comma, semicolon or tab, detected automatically) and Excel workbooks (.xlsx). The header row is found among the first 20 rows, so title rows above it do no harm; in a workbook, the sheet with the clearest header is read.",
    columnsTitle: "Columns",
    columns:
      "Headers are matched without regard to case, spaces or punctuation, in English, German and French. A column the app does not recognise can be assigned by hand in the import dialog.",
    rules: [
      "One column fills one field. A column “Versicherungssumme” is the sum insured and never the maximum indemnity as well.",
      "Amounts may carry a currency sign and thousands separators, such as “25.000 €” or “1,250,000.00”, and a unit in the cell or the header, such as “3.6m”, “500 T€” or “VS (T€)”. Implausible amounts get a note in the preview.",
      "A German postcode that lost its leading zero in Excel is repaired.",
    ],
    previewTitle: "Preview before the import",
    preview: [
      "A preview lists every row before anything is imported. Rows can be ticked, edited and filtered to those with a note.",
      "Duplicates are marked and skipped: the same name and address twice in the file, or a site that is already in the portfolio under the same name with the same address or less than 150 m away. Coordinates outside Germany or with latitude and longitude swapped are flagged, as are a missing or malformed postcode and two rows at the same address under different names. Skipped rows are listed with the reason.",
      "“Check addresses” looks up each address. For one that is not found, the app suggests a correction from fixed rules: spacing, abbreviations written out, the house number separated, the postcode before the town. Only if you allow it for this import, an AI model suggests a correction for the rows still not found; it receives the address text alone.",
    ],
    renewalTitle: "Updating an existing portfolio",
    renewal: [
      "To bring a portfolio up to date at renewal, choose “Update existing book” in the import dialog. It overwrites the contract data of matching sites and keeps boundaries, counts and notes. See ",
      "Reports and exports",
      ".",
    ],
    samplesTitle: "Sample datasets",
    samples: [
      "No portfolio at hand? The app offers sample data in the empty location list: five files with 10 to 500 real dealerships, included in the app and usable offline. The same files are in the ",
      "German car dealership dataset",
      ", with name, address, coordinates and website from OpenStreetMap. Smaller sets are subsets of larger ones, spread over the federal states in proportion.",
    ],
    samplesNote:
      "The files carry no contract data (sum insured, business type, maximum indemnity, deductible); those fields stay empty. Records were not verified individually and are meant for testing. Data © OpenStreetMap contributors, ODbL 1.0.",
    exampleTitle: "Minimal example",
  },
  de: {
    files:
      "Die App liest CSV-, TSV- und TXT-Dateien (Komma, Semikolon oder Tab, automatisch erkannt) und Excel-Arbeitsmappen (.xlsx). Die Kopfzeile wird unter den ersten 20 Zeilen gesucht, Titelzeilen darüber stören also nicht; aus einer Arbeitsmappe wird das Blatt mit der eindeutigsten Kopfzeile gelesen.",
    columnsTitle: "Spalten",
    columns:
      "Überschriften werden ohne Rücksicht auf Groß- und Kleinschreibung, Leerzeichen und Satzzeichen zugeordnet, auf Englisch, Deutsch und Französisch. Eine Spalte, die die App nicht erkennt, lässt sich im Importdialog von Hand zuordnen.",
    rules: [
      "Eine Spalte füllt ein Feld. Eine Spalte „Versicherungssumme“ ist die Versicherungssumme und nie zugleich die Höchstentschädigung.",
      "Beträge dürfen Währungszeichen und Tausendertrennzeichen enthalten, etwa „25.000 €“ oder „1,250,000.00“, und eine Einheit in der Zelle oder Überschrift, etwa „3,6 Mio“, „500 T€“ oder „VS (T€)“. Unplausible Beträge bekommen einen Hinweis in der Vorschau.",
      "Eine deutsche Postleitzahl, die in Excel ihre führende Null verloren hat, wird repariert.",
    ],
    previewTitle: "Vorschau vor dem Import",
    preview: [
      "Eine Vorschau zeigt jede Zeile, bevor etwas importiert wird. Zeilen lassen sich an- und abwählen, bearbeiten und auf die mit Hinweis filtern.",
      "Dubletten werden markiert und übersprungen: derselbe Name mit derselben Adresse zweimal in der Datei oder ein Standort, der schon unter demselben Namen mit derselben Adresse oder weniger als 150 m entfernt im Portfolio steht. Koordinaten außerhalb Deutschlands oder mit vertauschter Breite und Länge werden gemeldet, ebenso eine fehlende oder falsche Postleitzahl und zwei Zeilen mit derselben Adresse unter verschiedenen Namen. Nicht übernommene Zeilen stehen mit Grund in einer Liste.",
      "„Adressen prüfen“ schlägt jede Adresse nach. Für eine nicht gefundene Adresse schlägt die App eine Korrektur nach festen Regeln vor: Leerzeichen, ausgeschriebene Abkürzungen, abgetrennte Hausnummer, Postleitzahl vor dem Ort. Nur wenn du es für diesen Import erlaubst, schlägt ein KI-Modell für die weiterhin nicht gefundenen Zeilen eine Korrektur vor; es erhält allein den Adresstext.",
    ],
    renewalTitle: "Ein bestehendes Portfolio aktualisieren",
    renewal: [
      "Um ein Portfolio zur Erneuerung auf den neuen Stand zu bringen, wähle im Importdialog „Bestand aktualisieren“. Das überschreibt die Vertragsdaten passender Standorte und behält Grenzen, Zählungen und Notizen. Siehe ",
      "Berichte und Exporte",
      ".",
    ],
    samplesTitle: "Beispieldatensätze",
    samples: [
      "Kein Portfolio zur Hand? Die App bietet in der leeren Standortliste Beispieldaten an: fünf Dateien mit 10 bis 500 echten Autohäusern, in der App enthalten und offline nutzbar. Dieselben Dateien liegen im ",
      "Datensatz deutscher Autohäuser",
      ", mit Name, Adresse, Koordinaten und Website aus OpenStreetMap. Kleinere Sets sind Teilmengen der größeren und proportional über die Bundesländer verteilt.",
    ],
    samplesNote:
      "Die Dateien enthalten keine Vertragsdaten (Versicherungssumme, Geschäftsart, Höchstentschädigung, Selbstbehalt); diese Felder bleiben leer. Die Einträge wurden nicht einzeln geprüft und sind zum Testen gedacht. Daten © OpenStreetMap-Mitwirkende, ODbL 1.0.",
    exampleTitle: "Minimalbeispiel",
  },
  fr: {
    files:
      "L’application lit les fichiers CSV, TSV et TXT (virgule, point-virgule ou tabulation, détectés automatiquement) et les classeurs Excel (.xlsx). La ligne d’en-tête est cherchée parmi les 20 premières lignes ; les lignes de titre au-dessus ne gênent donc pas. Dans un classeur, la feuille dont l’en-tête est le plus clair est lue.",
    columnsTitle: "Colonnes",
    columns:
      "Les en-têtes sont reconnus sans tenir compte de la casse, des espaces ni de la ponctuation, en anglais, en allemand et en français. Une colonne que l’application ne reconnaît pas peut être attribuée à la main dans la boîte de dialogue d’import.",
    rules: [
      "Une colonne remplit un seul champ. Une colonne « Versicherungssumme » est la somme assurée et jamais aussi l’indemnité maximale.",
      "Les montants peuvent comporter un symbole monétaire et des séparateurs de milliers, comme « 25.000 € » ou « 1,250,000.00 », et une unité dans la cellule ou l’en-tête, comme « 3,6 Mio », « 500 T€ » ou « VS (T€) ». Les montants peu plausibles sont signalés dans l’aperçu.",
      "Un code postal allemand qui a perdu son zéro initial dans Excel est réparé.",
    ],
    previewTitle: "Aperçu avant l’import",
    preview: [
      "Un aperçu liste chaque ligne avant tout import. Les lignes peuvent être cochées, modifiées et filtrées sur celles qui portent une remarque.",
      "Les doublons sont signalés et ignorés : le même nom avec la même adresse deux fois dans le fichier, ou un site déjà présent dans le portefeuille sous le même nom, à la même adresse ou à moins de 150 m. Les coordonnées hors d’Allemagne ou dont latitude et longitude sont inversées sont signalées, de même qu’un code postal manquant ou erroné et deux lignes à la même adresse sous des noms différents. Les lignes non reprises sont listées avec leur motif.",
      "« Vérifier les adresses » recherche chaque adresse. Pour une adresse introuvable, l’application propose une correction selon des règles fixes : espaces, abréviations développées, numéro de rue séparé, code postal avant la ville. Seulement si vous l’autorisez pour cet import, un modèle d’IA propose une correction pour les lignes toujours introuvables ; il ne reçoit que le texte de l’adresse.",
    ],
    renewalTitle: "Mettre à jour un portefeuille existant",
    renewal: [
      "Pour mettre un portefeuille à jour au renouvellement, choisissez « Mettre à jour le portefeuille » dans la boîte de dialogue d’import. Cela remplace les données de contrat des sites correspondants et conserve limites, comptages et notes. Voir ",
      "Rapports et exports",
      ".",
    ],
    samplesTitle: "Jeux de données d’exemple",
    samples: [
      "Pas de portefeuille sous la main ? L’application propose des données d’exemple dans la liste de sites vide : cinq fichiers de 10 à 500 vraies concessions, inclus dans l’application et utilisables hors ligne. Les mêmes fichiers se trouvent dans le ",
      "jeu de données de concessions allemandes",
      ", avec nom, adresse, coordonnées et site web issus d’OpenStreetMap. Les petits jeux sont des sous-ensembles des plus grands, répartis proportionnellement entre les Länder.",
    ],
    samplesNote:
      "Les fichiers ne contiennent aucune donnée de contrat (somme assurée, type d’activité, indemnité maximale, franchise) ; ces champs restent vides. Les entrées n’ont pas été vérifiées une à une et servent aux tests. Données © contributeurs OpenStreetMap, ODbL 1.0.",
    exampleTitle: "Exemple minimal",
  },
};

function importPage(lang: Lang): React.ReactNode {
  const t = T[lang];
  return (
    <>
      <p>{t.files}</p>
      <H2 id="columns">{t.columnsTitle}</H2>
      <p>{t.columns}</p>
      <FieldTable lang={lang} />
      <ul className="text-muted-foreground list-disc space-y-1 pl-5">
        {t.rules.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ul>
      <H2 id="preview">{t.previewTitle}</H2>
      {t.preview.map((text, i) => (
        <p key={i} className={i > 0 ? "text-muted-foreground" : undefined}>
          {text}
        </p>
      ))}
      <H2 id="renewal">{t.renewalTitle}</H2>
      <p>
        {t.renewal[0]}
        <A href={sitePath("import-format", "reports", "#renewal")}>{t.renewal[1]}</A>
        {t.renewal[2]}
      </p>
      <H2 id="sample-datasets">{t.samplesTitle}</H2>
      <p>
        {t.samples[0]}
        <A href={DATASET_REPO_URL}>{t.samples[1]}</A>
        {t.samples[2]}
      </p>
      <SampleDatasets lang={lang} />
      <p className="text-muted-foreground text-sm">{t.samplesNote}</p>
      <H2 id="sample">{t.exampleTitle}</H2>
      <CodeBlock code={SAMPLE_CSV} plain />
    </>
  );
}

export const IMPORT_PAGE: Localized<React.ReactNode> = {
  en: importPage("en"),
  de: importPage("de"),
  fr: importPage("fr"),
};

const SAMPLE_DATASET_LABEL: Localized<(locations: number, states: number) => string> = {
  en: (n, s) => `${n} locations · ${s} federal states`,
  de: (n, s) => `${n} Standorte · ${s} Bundesländer`,
  fr: (n, s) => `${n} sites · ${s} Länder`,
};

function SampleDatasets({ lang }: { lang: Lang }): React.JSX.Element {
  return (
    <ul className="divide-y rounded-lg border">
      {SAMPLE_DATASETS.map((d) => (
        <li
          key={d.locations}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm"
        >
          <span className="font-medium">
            {SAMPLE_DATASET_LABEL[lang](d.locations, d.states)}
          </span>
          <span className="flex gap-2">
            <Button asChild variant="outline" size="sm">
              <a href={d.csv} aria-label={`CSV, ${SAMPLE_DATASET_LABEL[lang](d.locations, d.states)}`}>
                <FileText /> CSV
              </a>
            </Button>
            <Button asChild variant="outline" size="sm">
              <a href={d.xlsx} aria-label={`Excel, ${SAMPLE_DATASET_LABEL[lang](d.locations, d.states)}`}>
                <FileSpreadsheet /> Excel
              </a>
            </Button>
          </span>
        </li>
      ))}
    </ul>
  );
}
