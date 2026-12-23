import { Fragment } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import { A, Code, H2 } from "@/components/docs-blocks";
import { CodeBlock } from "@/components/code-block";
import { DocsFigure, type Figure } from "@/components/docs-figure";
import { type Section, Sections } from "@/components/docs-guide";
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
    field: { en: "Business type", de: "Geschäftsart", fr: "Type d’affaire" },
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
  en: ["Field", "Headers that are recognized, for example", "Note"],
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

const COLUMNS_FIGURE: Figure = {
  shot: "import-columns",
  caption: { en: "The top of the import dialog. Names and amounts in all pictures on this page are made up.", de: "Der obere Teil des Import-Dialogs. Namen und Beträge in allen Bildern dieser Seite sind erfunden.", fr: "Le haut de la fenêtre d’import. Les noms et montants de toutes les images de cette page sont inventés." },
  legend: { en: ["How many rows of the file can be imported.", "What the app recognized: the field on the left, the column of your file on the right.", "Columns the app did not recognize.", "Choose the field a column belongs to, or leave it at “Do not use”. Then “Apply assignment”; edits in the preview start over."], de: ["Wie viele Zeilen der Datei sich importieren lassen.", "Was die App erkannt hat: links das Feld, rechts die Spalte deiner Datei.", "Spalten, die die App nicht erkannt hat.", "Wähle das Feld zur Spalte oder lass „Nicht verwenden“ stehen. Dann „Zuordnung übernehmen“; Änderungen in der Vorschau beginnen dabei neu."], fr: ["Combien de lignes du fichier peuvent être importées.", "Ce que l’application a reconnu : à gauche le champ, à droite la colonne de votre fichier.", "Les colonnes que l’application n’a pas reconnues.", "Choisissez le champ d’une colonne ou laissez « Ne pas utiliser ». Puis « Appliquer l’affectation » ; les modifications de l’aperçu recommencent."] },
};

const PREVIEW_FIGURE: Figure = {
  shot: "import-preview",
  caption: { en: "The preview in the import dialog, with two rows that carry a note.", de: "Die Vorschau im Import-Dialog mit zwei Zeilen, die einen Hinweis tragen.", fr: "L’aperçu dans la fenêtre d’import, avec deux lignes portant une remarque." },
  legend: { en: ["Rows selected, out of all rows that can be imported.", "This filter is on at first. Click it to see the rows without a note too.", "Looks up the addresses before the import.", "Rows that are left out, with the reason. Here a duplicate.", "A note on the row. It can be imported all the same.", "How the site gets its place: by its address or by coordinates from the file."], de: ["Ausgewählte Zeilen von allen, die sich importieren lassen.", "Dieser Filter ist anfangs an. Ein Klick zeigt auch die Zeilen ohne Hinweis.", "Schlägt die Adressen vor dem Import nach.", "Zeilen, die nicht übernommen werden, mit Grund. Hier eine Dublette.", "Ein Hinweis zur Zeile. Importieren lässt sie sich trotzdem.", "Wie der Standort seinen Ort bekommt: über die Adresse oder über Koordinaten aus der Datei."], fr: ["Lignes sélectionnées parmi celles qui peuvent être importées.", "Ce filtre est actif au départ. Un clic affiche aussi les lignes sans remarque.", "Recherche les adresses avant l’import.", "Les lignes non reprises, avec la raison. Ici, un doublon.", "Une remarque sur la ligne. L’import reste possible.", "Comment le site est placé : par son adresse ou par les coordonnées du fichier."] },
};

const RENEWAL_FIGURE: Figure = {
  shot: "renewal-preview",
  caption: { en: "The preview when an existing portfolio is updated.", de: "Die Vorschau beim Aktualisieren eines Bestands.", fr: "L’aperçu lors de la mise à jour d’un portefeuille." },
  legend: { en: ["A known site with new contract data: old value, arrow, new value.", "A known site without a change.", "A new site. It is added and analyzed.", "Sites of the portfolio that are missing in the file. They stay unless you tick them for removal."], de: ["Ein bekannter Standort mit neuen Vertragsdaten: alter Wert, Pfeil, neuer Wert.", "Ein bekannter Standort ohne Änderung.", "Ein neuer Standort. Er kommt hinzu und wird analysiert.", "Standorte des Bestands, die in der Datei fehlen. Sie bleiben, außer du markierst sie zum Entfernen."], fr: ["Un site connu avec de nouvelles données de contrat : ancienne valeur, flèche, nouvelle valeur.", "Un site connu sans changement.", "Un nouveau site. Il est ajouté et analysé.", "Les sites du portefeuille absents du fichier. Ils restent, sauf si vous les cochez pour les retirer."] },
};

/** The rest of the import dialog, one section per question. */
const DIALOG: Section[] = [
  {
    id: "check-addresses",
    title: { en: "Check addresses before the import", de: "Adressen vor dem Import prüfen", fr: "Vérifier les adresses avant l’import" },
    figure: {
      shot: "address-check",
      caption: {
        en: "Four rows after the check, each with a different result.",
        de: "Vier Zeilen nach der Prüfung, jede mit einem anderen Ergebnis.",
        fr: "Quatre lignes après la vérification, chacune avec un résultat différent.",
      },
      legend: {
        en: [
          "Found. The address that was found is shown in green; compare it briefly.",
          "Only the street was found, not the house number.",
          "Found, but under a different postcode.",
          "Not found. The row stays selected, so correct it or untick it.",
        ],
        de: [
          "Gefunden. Die gefundene Adresse steht in Grün; vergleiche sie kurz.",
          "Nur die Straße wurde gefunden, nicht die Hausnummer.",
          "Gefunden, aber unter einer anderen Postleitzahl.",
          "Nicht gefunden. Die Zeile bleibt ausgewählt, also korrigiere sie oder nimm den Haken heraus.",
        ],
        fr: [
          "Trouvée. L’adresse trouvée s’affiche en vert ; comparez-la rapidement.",
          "Seule la rue a été trouvée, pas le numéro.",
          "Trouvée, mais sous un autre code postal.",
          "Introuvable. La ligne reste sélectionnée : corrigez-la ou décochez-la.",
        ],
      },
    },
    body: { en: ["“Check addresses (n)” is worth the wait: a site in the wrong place gets the wrong outline, the wrong count and perhaps the wrong hail zone.", "The button looks up every ticked row that is placed by its address; n is how many are left. Rows with coordinates and sites already in the portfolio are not looked up, so without such rows there is no button.", "For an address it cannot find, the app suggests a correction from fixed rules, such as abbreviations written out or the postcode before the town. An AI model helps only if you allow it for this import, and it receives the address text alone."], de: ["„Adressen prüfen (n)“ lohnt sich: Ein Standort am falschen Ort bekommt den falschen Umriss, die falsche Fahrzeugzahl und vielleicht die falsche Hagelzone.", "Der Knopf schlägt jede angekreuzte Zeile nach, die über ihre Adresse verortet wird; n sagt, wie viele noch offen sind. Zeilen mit Koordinaten und Standorte, die schon im Portfolio sind, werden nicht nachgeschlagen. Gibt es nur solche, fehlt der Knopf.", "Für eine nicht gefundene Adresse schlägt die App eine Korrektur nach festen Regeln vor, etwa ausgeschriebene Abkürzungen oder die Postleitzahl vor dem Ort. Ein KI-Modell hilft nur, wenn du es für diesen Import erlaubst, und erhält allein den Adresstext."], fr: ["« Vérifier les adresses (n) » vaut l’attente : un site mal placé reçoit un mauvais contour, un mauvais nombre et peut-être une mauvaise zone de grêle.", "Le bouton recherche chaque ligne cochée placée par son adresse ; n indique combien il en reste. Les lignes avec coordonnées et les sites déjà présents dans le portefeuille ne sont pas recherchés ; s’il n’y en a pas d’autres, le bouton n’apparaît pas.", "Pour une adresse introuvable, l’application propose une correction selon des règles fixes, par exemple des abréviations développées ou le code postal avant la ville. Un modèle d’IA n’aide que si vous l’autorisez pour cet import, et il ne reçoit que le texte de l’adresse."] },
    table: {
      head: { en: ["Result", "What to do"], de: ["Ergebnis", "Was tun"], fr: ["Résultat", "Que faire"] },
      rows: { en: [["Address not found", "Correct the row with the pencil, or apply the “Suggested correction”. If you import it anyway, it waits above the location list and enters no sum."], ["Only the street was found, not no. X", "Check the house number. The site is placed roughly, so check its outline first."], ["Found in postcode A instead of B", "Compare street and town: the match may be in another place."], ["Postcode missing", "Add it. Without a postcode the hail zone is only estimated."], ["Coordinates lie outside Germany, or latitude/longitude swapped", "Correct the file. The row is not selected."], ["Check failed", "The address service did not answer. Try again later."]], de: [["Adresse nicht gefunden", "Zeile mit dem Stift korrigieren oder den „Korrekturvorschlag“ übernehmen. Importierst du sie trotzdem, wartet sie über der Standortliste und geht in keine Summe ein."], ["Nur die Straße gefunden, nicht Nr. X", "Hausnummer prüfen. Der Standort liegt nur ungefähr richtig, prüf also zuerst seinen Umriss."], ["Gefunden in PLZ A statt B", "Straße und Ort vergleichen: Der Treffer kann in einem anderen Ort liegen."], ["PLZ fehlt", "Ergänzen. Ohne Postleitzahl wird die Hagelzone nur geschätzt."], ["Koordinaten außerhalb Deutschlands oder Breite/Länge vertauscht", "Die Datei korrigieren. Die Zeile ist nicht ausgewählt."], ["Prüfung fehlgeschlagen", "Der Adressdienst hat nicht geantwortet. Später erneut versuchen."]], fr: [["Adresse introuvable", "Corrigez la ligne avec le crayon ou appliquez la « Correction proposée ». Si vous l’importez quand même, elle attend au-dessus de la liste et n’entre dans aucune somme."], ["Seule la rue a été trouvée, pas le n° X", "Vérifiez le numéro. Le site est placé approximativement ; vérifiez d’abord son contour."], ["Trouvé dans le code postal A au lieu de B", "Comparez la rue et la ville : le résultat peut se trouver ailleurs."], ["Code postal manquant", "Ajoutez-le. Sans code postal, la zone de grêle n’est qu’estimée."], ["Coordonnées hors d’Allemagne, ou latitude/longitude inversées", "Corrigez le fichier. La ligne n’est pas sélectionnée."], ["Échec de la vérification", "Le service d’adresses n’a pas répondu. Réessayez plus tard."]] },
    },
  },
  {
    id: "destination",
    title: { en: "Destination: new, add or update?", de: "Ziel: neu, hinzufügen oder aktualisieren?", fr: "Destination : nouveau, ajout ou mise à jour ?" },
    body: { en: ["The app asks this only if the open portfolio already contains sites."], de: ["Die App fragt das nur, wenn das geöffnete Portfolio schon Standorte enthält."], fr: ["L’application ne le demande que si le portefeuille ouvert contient déjà des sites."] },
    table: {
      head: { en: ["Choice", "Use it for", "What happens"], de: ["Auswahl", "Wofür", "Was geschieht"], fr: ["Choix", "Pour quoi", "Ce qui se passe"] },
      rows: { en: [["Create a new portfolio", "A new inquiry or a separate book", "The rows become a portfolio of their own. If the name exists already, a second one with the same name is created."], ["Add to “…”", "More sites for the open portfolio, for example to see the accumulation with your existing business", "New sites are added. Sites already there are skipped."], ["Update existing book", "Renewal", "Contract data of known sites are replaced; outlines, counts and notes stay."]], de: [["Neues Portfolio anlegen", "Eine neue Anfrage oder ein eigener Bestand", "Die Zeilen werden ein eigenes Portfolio. Gibt es den Namen schon, entsteht ein zweites mit demselben Namen."], ["Zu „…“ hinzufügen", "Weitere Standorte für das geöffnete Portfolio, etwa um die Kumulation mit deinem Bestand zu sehen", "Neue Standorte kommen hinzu. Schon vorhandene werden übersprungen."], ["Bestand aktualisieren", "Erneuerung", "Vertragsdaten bekannter Standorte werden ersetzt; Umrisse, Fahrzeugzahlen und Notizen bleiben."]], fr: [["Créer un nouveau portefeuille", "Une nouvelle demande ou un portefeuille séparé", "Les lignes forment leur propre portefeuille. Si le nom existe déjà, un second du même nom est créé."], ["Ajouter à « … »", "D’autres sites pour le portefeuille ouvert, par exemple pour voir le cumul avec votre portefeuille existant", "Les nouveaux sites sont ajoutés. Ceux déjà présents sont ignorés."], ["Mettre à jour le portefeuille", "Renouvellement", "Les données de contrat des sites connus sont remplacées ; contours, nombres et notes restent."]] },
    },
  },
  {
    id: "business-type",
    title: { en: "Business type: existing or new", de: "Geschäftsart: Bestand oder neu", fr: "Type d’affaire : existant ou nouveau" },
    body: { en: ["Say whether you insure the sites already. If the file has a column for it, “Per location from the file” is offered; otherwise choose existing or new business for the whole file. A row without an entry counts as new business.", "The hail EAL is calculated in the same way for both. The difference shows in the insured neighbors and in storms on the map, see [what counts where](dashboard#what-counts). You can change the type of a site later."], de: ["Gib an, ob ihr die Standorte schon versichert. Hat die Datei eine Spalte dafür, steht „Je Standort aus der Datei“ zur Wahl; sonst wählst du Bestands- oder Neugeschäft für die ganze Datei. Eine Zeile ohne Angabe zählt als Neugeschäft.", "Die Hagel-EAL wird für beide gleich berechnet. Der Unterschied zeigt sich bei den versicherten Nachbarn und bei Unwettern auf der Karte, siehe [Was wo mitzählt](dashboard#what-counts). Die Geschäftsart eines Standorts kannst du später ändern."], fr: ["Indiquez si vous assurez déjà les sites. Si le fichier contient une colonne pour cela, « Par site depuis le fichier » est proposé ; sinon, choisissez existant ou nouveau pour tout le fichier. Une ligne sans indication compte comme affaire nouvelle.", "L’EAL grêle est calculée de la même façon pour les deux. La différence apparaît chez les voisins assurés et pour les orages sur la carte, voir [ce qui compte et où](dashboard#what-counts). Le type d’un site peut être changé plus tard."] },
  },
  {
    id: "assumptions",
    title: { en: "Assumptions for the analysis", de: "Annahmen für die Analyse", fr: "Hypothèses pour l’analyse" },
    body: { en: ["If in doubt, leave the four values as they are. All of them can be changed later under [parameters](parameters), and the figures follow at once.", "When sites go into an existing portfolio, its own parameters apply and the fields are not shown. A “Parameter template” fills in values you have saved before."], de: ["Im Zweifel lass die vier Werte, wie sie sind. Alle lassen sich später unter [Parameter](parameters) ändern, und die Zahlen ziehen sofort nach.", "Kommen Standorte in ein bestehendes Portfolio, gelten dessen Parameter, und die Felder erscheinen nicht. Eine „Parameter-Vorlage“ füllt früher gespeicherte Werte ein."], fr: ["Dans le doute, laissez les quatre valeurs telles quelles. Toutes se modifient plus tard sous [paramètres](parameters), et les chiffres suivent aussitôt.", "Si les sites rejoignent un portefeuille existant, ses paramètres s’appliquent et les champs ne s’affichent pas. Un « Modèle de paramètres » reprend des valeurs enregistrées auparavant."] },
    table: {
      head: { en: ["Field", "Default", "What it does", "When to change it"], de: ["Feld", "Vorgabe", "Was es bewirkt", "Wann ändern"], fr: ["Champ", "Par défaut", "Ce qu’il fait", "Quand le modifier"] },
      rows: { en: [["Value per vehicle", "€25,000", "Multiplies the count to give the exposure. A value for a site in the file takes precedence.", "If the lots mostly hold much cheaper or more expensive vehicles"], ["Area per vehicle", "25 m²", "Used for estimates from the area and for the parking capacity. No effect on a real count.", "Rarely"], ["Accumulation radius", "10 km", "How close two sites must be to form an accumulation.", "If your company uses another distance"], ["Hail-zone review threshold", "Zone 5", "From this zone on, the dashboard shows a critical review note. It changes nothing else, neither the EAL nor the review queue.", "If you want notes for zone 4 as well"]], de: [["Wert je Fahrzeug", "25.000 €", "Ergibt mit der Fahrzeugzahl das Exposure. Ein Wert je Standort in der Datei geht vor.", "Wenn auf den Höfen überwiegend viel günstigere oder teurere Fahrzeuge stehen"], ["Fläche pro Fahrzeug", "25 m²", "Dient Schätzungen aus der Fläche und der Stellplatzkapazität. Wirkt nicht auf eine echte Zählung.", "Selten"], ["Kumulationsradius", "10 km", "Wie nah zwei Standorte liegen müssen, um eine Kumulation zu bilden.", "Wenn euer Haus mit einer anderen Entfernung arbeitet"], ["Prüfschwelle Hagelzone", "Zone 5", "Ab dieser Zone zeigt das Dashboard einen kritischen Prüfhinweis. Sonst ändert sich nichts, weder die EAL noch die Prüfliste.", "Wenn du auch zu Zone 4 Hinweise willst"]], fr: [["Valeur par véhicule", "25 000 €", "Donne l’exposition avec le nombre de véhicules. Une valeur par site dans le fichier est prioritaire.", "Si les terrains portent surtout des véhicules bien moins ou bien plus chers"], ["Surface par véhicule", "25 m²", "Sert aux estimations de surface et à la capacité de stationnement. Sans effet sur un vrai comptage.", "Rarement"], ["Rayon de cumul", "10 km", "La distance à laquelle deux sites forment un cumul.", "Si votre société utilise une autre distance"], ["Seuil de vérification zone de grêle", "Zone 5", "À partir de cette zone, le tableau de bord affiche un point critique à vérifier. Rien d’autre ne change, ni l’EAL ni la file de vérification.", "Si vous voulez aussi des points pour la zone 4"]] },
    },
  },
  {
    id: "start-import",
    title: { en: "Start the import", de: "Den Import starten", fr: "Lancer l’import" },
    figure: {
      shot: "import-unlocated",
      caption: {
        en: "After the import: one address was not found, so its row waits above the location list. Base map: basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0.",
        de: "Nach dem Import: Eine Adresse wurde nicht gefunden, ihre Zeile wartet deshalb über der Standortliste. Basiskarte: basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0.",
        fr: "Après l’import : une adresse est introuvable, sa ligne attend donc au-dessus de la liste des sites. Fond de carte : basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0.",
      },
      legend: {
        en: [
          "How many rows are not on the map yet.",
          "The reason. “Try again” in the red notice repeats the search.",
          "“Correct address” gives the row its place.",
          "“Discard row” removes it.",
        ],
        de: [
          "Wie viele Zeilen noch nicht auf der Karte sind.",
          "Der Grund. „Erneut versuchen“ im roten Hinweis wiederholt die Suche.",
          "„Adresse korrigieren“ gibt der Zeile ihren Ort.",
          "„Zeile verwerfen“ entfernt sie.",
        ],
        fr: [
          "Combien de lignes ne sont pas encore sur la carte.",
          "La raison. « Réessayer » dans l’avis rouge relance la recherche.",
          "« Corriger l’adresse » donne son emplacement à la ligne.",
          "« Supprimer la ligne » la retire.",
        ],
      },
    },
    body: { en: ["“Import n locations” closes the dialog. The analysis then starts by itself and runs in the background.", "If the button is gray, the dialog says why, see [why is the import button gray?](troubleshooting#import-disabled). “No detection model installed” does not stop you, but the vehicles are then only estimated, see [detection model](troubleshooting#model-missing)."], de: ["„n Standorte importieren“ schließt den Dialog. Die Analyse startet dann von selbst und läuft im Hintergrund.", "Ist der Knopf grau, nennt der Dialog den Grund, siehe [Warum ist der Import-Knopf grau?](troubleshooting#import-disabled). „Kein Erkennungsmodell installiert“ hält dich nicht auf, die Fahrzeuge werden dann aber nur geschätzt, siehe [Erkennungsmodell](troubleshooting#model-missing)."], fr: ["« Importer n sites » ferme la fenêtre. L’analyse démarre alors d’elle-même et tourne en arrière-plan.", "Si le bouton est grisé, la fenêtre indique pourquoi, voir [pourquoi le bouton d’import est-il grisé ?](troubleshooting#import-disabled). « Aucun modèle de détection installé » ne vous bloque pas, mais les véhicules sont alors seulement estimés, voir [modèle de détection](troubleshooting#model-missing)."] },
  },
];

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
      "The app reads CSV, TSV and TXT files (comma, semicolon or tab, detected automatically) and Excel workbooks (.xlsx). The header row is found among the first 20 rows, so title rows above it do no harm; in a workbook, the sheet with the clearest header is read, and if others hold locations too, the dialog lets you pick one.",
    columnsTitle: "Columns",
    columns:
      "Headers are matched without regard to case, spaces or punctuation, in English, German and French. A column the app does not recognize can be assigned by hand in the import dialog.",
    rules: [
      "One column fills one field. A column “Versicherungssumme” is the sum insured and never the maximum indemnity as well.",
      "Amounts may carry a currency sign and thousands separators, such as “25.000 €” or “1,250,000.00”, and a unit in the cell or the header, such as “3.6m”, “500 T€” or “VS (T€)”. Implausible amounts get a note in the preview.",
      "A German postcode that lost its leading zero in Excel is repaired.",
    ],
    previewTitle: "Preview before the import",
    preview: [
      "A preview shows the rows before anything is imported. If some rows carry a note, it first shows only those; click “Only with notes” to see all of them. The counter next to “Preview” always covers the whole file. The box deselects a row, the pencil corrects it.",
      "Duplicates are marked and skipped: the same name and address twice in the file, or a site that is already in the portfolio under the same name with the same address or less than 150 m away. Coordinates outside Germany or with latitude and longitude swapped are flagged, as are a missing or malformed postcode and two rows at the same address under different names. Skipped rows are listed with the reason.",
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
      "Die App liest CSV-, TSV- und TXT-Dateien (Komma, Semikolon oder Tab, automatisch erkannt) und Excel-Arbeitsmappen (.xlsx). Die Kopfzeile wird unter den ersten 20 Zeilen gesucht, Titelzeilen darüber stören also nicht; aus einer Arbeitsmappe wird das Blatt mit der eindeutigsten Kopfzeile gelesen; enthalten weitere Blätter Standorte, kannst du im Dialog eines auswählen.",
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
      "Eine Vorschau zeigt die Zeilen, bevor etwas importiert wird. Tragen einige Zeilen einen Hinweis, siehst du zuerst nur diese; ein Klick auf „Nur mit Hinweisen“ zeigt alle. Der Zähler neben „Vorschau“ gilt immer für die ganze Datei. Das Kästchen wählt eine Zeile ab, der Stift korrigiert sie.",
      "Dubletten werden markiert und übersprungen: derselbe Name mit derselben Adresse zweimal in der Datei oder ein Standort, der schon unter demselben Namen mit derselben Adresse oder weniger als 150 m entfernt im Portfolio steht. Koordinaten außerhalb Deutschlands oder mit vertauschter Breite und Länge werden gemeldet, ebenso eine fehlende oder falsche Postleitzahl und zwei Zeilen mit derselben Adresse unter verschiedenen Namen. Nicht übernommene Zeilen stehen mit Grund in einer Liste.",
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
      "L’application lit les fichiers CSV, TSV et TXT (virgule, point-virgule ou tabulation, détectés automatiquement) et les classeurs Excel (.xlsx). La ligne d’en-tête est cherchée parmi les 20 premières lignes ; les lignes de titre au-dessus ne gênent donc pas. Dans un classeur, la feuille dont l’en-tête est le plus clair est lue ; si d’autres feuilles contiennent des sites, vous pouvez en choisir une dans la boîte de dialogue.",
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
      "Un aperçu montre les lignes avant tout import. Si certaines portent une remarque, il n’affiche d’abord que celles-ci ; un clic sur « Seulement avec remarques » les montre toutes. Le compteur à côté d’« Aperçu » porte toujours sur le fichier entier. La case désélectionne une ligne, le crayon la corrige.",
      "Les doublons sont signalés et ignorés : le même nom avec la même adresse deux fois dans le fichier, ou un site déjà présent dans le portefeuille sous le même nom, à la même adresse ou à moins de 150 m. Les coordonnées hors d’Allemagne ou dont latitude et longitude sont inversées sont signalées, de même qu’un code postal manquant ou erroné et deux lignes à la même adresse sous des noms différents. Les lignes non reprises sont listées avec leur motif.",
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
      "Les fichiers ne contiennent aucune donnée de contrat (somme assurée, type d’affaire, indemnité maximale, franchise) ; ces champs restent vides. Les entrées n’ont pas été vérifiées une à une et servent aux tests. Données © contributeurs OpenStreetMap, ODbL 1.0.",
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
      <DocsFigure {...COLUMNS_FIGURE} />
      <FieldTable lang={lang} />
      <ul className="text-muted-foreground list-disc space-y-1 pl-5">
        {t.rules.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ul>
      <H2 id="preview">{t.previewTitle}</H2>
      {t.preview.map((text, i) => (
        <Fragment key={i}>
          <p className={i > 0 ? "text-muted-foreground" : undefined}>{text}</p>
          {i === 0 && <DocsFigure {...PREVIEW_FIGURE} />}
        </Fragment>
      ))}
      <Sections sections={DIALOG} lang={lang} />
      <H2 id="renewal">{t.renewalTitle}</H2>
      <p>
        {t.renewal[0]}
        <A href={sitePath("import-format", "reports", "#renewal")}>{t.renewal[1]}</A>
        {t.renewal[2]}
      </p>
      <DocsFigure {...RENEWAL_FIGURE} />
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
