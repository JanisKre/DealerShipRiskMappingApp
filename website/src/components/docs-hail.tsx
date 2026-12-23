import { A, Callout, H2 } from "@/components/docs-blocks";
import { rich, type Section, Sections } from "@/components/docs-guide";
import { CodeBlock } from "@/components/code-block";
import type { Lang, Localized } from "@/lib/i18n";
import { repoFile } from "@/lib/site";

/**
 * Hail risk scoring, and accumulations and hail scenarios. Facts and default
 * values follow docs/risk-model.md and desktop-app/src/shared/constants.ts;
 * update both pages when a default or the model version changes.
 */

const EAL_FORMULA = "EAL = N × λ × (p_S·S_S + p_M·S_M + p_L·S_L)";

const INTRO: Localized = {
  en: "The app assesses hail only. For each site it needs two things: how exposed the place is (the hail zone) and how many vehicles stand in the open (the count). From both it derives the expected annual loss.",
  de: "Die App bewertet ausschließlich Hagel. Für jeden Standort braucht sie zwei Dinge: wie gefährdet der Ort ist (die Hagelzone) und wie viele Fahrzeuge im Freien stehen (die Zählung). Aus beidem leitet sie den erwarteten Jahresschaden ab.",
  fr: "L’application évalue uniquement la grêle. Pour chaque site, il lui faut deux choses : le degré d’exposition du lieu (la zone de grêle) et le nombre de véhicules en plein air (le comptage). Elle en déduit la perte annuelle attendue.",
};

const SCORE: Section[] = [
  {
    id: "hail-zone",
    title: {
      en: "Where the hail zone comes from",
      de: "Woher die Hagelzone kommt",
      fr: "D’où vient la zone de grêle",
    },
    figure: {
      shot: "hail-zones",
      caption: {
        en: "The layer with the hail zones, legend open. Zones rise from north to south. Background map: basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0, © OpenStreetMap contributors.",
        de: "Die Ebene mit den Hagelzonen, die Legende ist geöffnet. Die Zonen steigen von Norden nach Süden. Hintergrundkarte: basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0, © OpenStreetMap-Mitwirkende.",
        fr: "La couche des zones de grêle, légende ouverte. Les zones augmentent du nord au sud. Fond de carte : basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0, © contributeurs OpenStreetMap.",
      },
      legend: {
        en: [
          "A circle with a number stands for several sites close together.",
          "The color key of the six zones.",
        ],
        de: [
          "Ein Kreis mit Zahl steht für mehrere eng benachbarte Standorte.",
          "Der Farbschlüssel der sechs Zonen.",
        ],
        fr: [
          "Un cercle avec un nombre représente plusieurs sites proches.",
          "La clé des couleurs des six zones.",
        ],
      },
    },
    body: {
      en: [
        "The hail score (0 to 100) comes, in this order, from a licensed provider you connect, from the hail zone of the postcode, or from an estimate based on weather data.",
        "The postcode zones are the app’s own zoning model: six classes from 1 (very low) to 6 (very high) for 8,183 German postcodes, as of 2024. It is not a GDV zone and not an insurer’s tariff zone, and it describes the regional hazard, not the individual site. The project does not document how the zones were derived. Zones 1 to 6 correspond to the scores 0, 20, 40, 60, 80 and 100.",
        "A site without a postcode zone, for example outside Germany, gets a zone estimated from Open-Meteo weather data: how often the air was unstable enough for strong thunderstorms during the last three complete April to September seasons. Such a zone is marked “≈” and carries a lower confidence.",
        "If the weather service is switched off, the site shows “No zone, no weather service” and a neutral placeholder. Treat its zone and EAL as missing, not as low.",
      ],
      de: [
        "Der Hagel-Score (0 bis 100) stammt in dieser Reihenfolge aus: einem lizenzierten Anbieter, den du anbindest, der Hagelzone der Postleitzahl oder einer Schätzung aus Wetterdaten.",
        "Die PLZ-Zonen sind das eigene Zonierungsmodell der App: sechs Klassen von 1 (sehr gering) bis 6 (sehr hoch) für 8.183 deutsche Postleitzahlen, Stand 2024. Es ist keine GDV-Zone und keine Tarifzone eines Versicherers und beschreibt die regionale Gefährdung, nicht den einzelnen Standort. Wie die Zonen hergeleitet wurden, ist im Projekt nicht dokumentiert. Die Zonen 1 bis 6 entsprechen den Scores 0, 20, 40, 60, 80 und 100.",
        "Ein Standort ohne PLZ-Zone, etwa im Ausland, bekommt eine aus Wetterdaten von Open-Meteo geschätzte Zone: wie oft die Luft in den letzten drei vollständigen Saisons von April bis September labil genug für starke Gewitter war. Eine solche Zone ist mit „≈“ markiert und hat eine geringere Konfidenz.",
        "Ist der Wetterdienst ausgeschaltet, zeigt der Standort „Keine Zone, kein Wetterdienst“ und einen neutralen Platzhalter. Behandle Zone und EAL dann als fehlend, nicht als niedrig.",
      ],
      fr: [
        "Le score grêle (0 à 100) provient, dans cet ordre, d’un fournisseur sous licence que vous connectez, de la zone de grêle du code postal ou d’une estimation fondée sur des données météo.",
        "Les zones par code postal sont le modèle de zonage propre à l’application : six classes de 1 (très faible) à 6 (très élevée) pour 8 183 codes postaux allemands, état 2024. Ce n’est ni une zone GDV ni la zone tarifaire d’un assureur, et il décrit l’aléa régional, pas le site lui-même. Le projet ne documente pas la manière dont les zones ont été établies. Les zones 1 à 6 correspondent aux scores 0, 20, 40, 60, 80 et 100.",
        "Un site sans zone par code postal, par exemple hors d’Allemagne, reçoit une zone estimée à partir des données météo d’Open-Meteo : la fréquence à laquelle l’air a été assez instable pour de forts orages pendant les trois dernières saisons complètes d’avril à septembre. Une telle zone est marquée « ≈ » et porte une confiance plus faible.",
        "Si le service météo est désactivé, le site affiche « Pas de zone, pas de service météo » et une valeur neutre. Considérez alors sa zone et son EAL comme manquantes, pas comme faibles.",
      ],
    },
    more: {
      page: "settings",
      label: { en: "Settings explained", de: "Einstellungen erklärt", fr: "Réglages expliqués" },
    },
  },
];

const EAL_TITLE: Localized = {
  en: "Expected annual loss",
  de: "Erwarteter Jahresschaden",
  fr: "Perte annuelle attendue",
};

const EAL_TEXT: Localized<[string, string, string, string]> = {
  en: [
    "The expected annual loss (EAL) per site is:",
    "N is the number of vehicles on the lot: your own count where you set one, otherwise the detector’s. λ is the number of hail damages per vehicle and year: the value of the site’s postcode, or of its hail zone where the table has none. p and S are the share and the loss per vehicle of small, medium and large damages. A loss per vehicle never exceeds the value per vehicle.",
    "The site detail prints the calculation, for example “65 vehicles × 0.00441 damages per vehicle and year × €4,709 = €1,349”. Without a vehicle count there is no EAL: the app says so instead of showing €0. The same holds when no aerial image could be loaded (“not counted, image unavailable”). Neither the sum insured nor an estimate from the lot area stands in for the count.",
    "The defaults come from a postcode loss table at 2025 prices with 8,321 postcodes; its data source is not documented. Sites without a postcode value use the mean of their zone: 0.0014, 0.0021, 0.0046, 0.0057, 0.0077 and 0.0116 for the zones 1 to 6. About 50 % of the damages are small (€2,119 per vehicle), 40 % medium (€5,621) and 10 % large (€13,991), which gives €4,709 per damaged vehicle. A λ you change applies to the whole zone, in place of the postcode values, and [can lower the EAL](parameters#zone-lambda-trap) although you raised it. The value per vehicle is €25,000. You edit all of them under Parameters → Hail EAL, and a change rescores every site.",
  ],
  de: [
    "Der erwartete Jahresschaden (EAL) je Standort ist:",
    "N ist die Zahl der Fahrzeuge auf dem Gelände: deine eigene Zählung, wo du eine gesetzt hast, sonst die der Erkennung. λ ist die Zahl der Hagelschäden je Fahrzeug und Jahr: der Wert der Postleitzahl oder, wo die Tabelle keinen hat, der Hagelzone. p und S sind Anteil und Schaden je Fahrzeug bei kleinen, mittleren und großen Schäden. Ein Schaden je Fahrzeug übersteigt nie den Wert je Fahrzeug.",
    "Das Standortdetail druckt die Rechnung aus, etwa „65 Fahrzeuge × 0,00441 Schäden je Fahrzeug und Jahr × 4.709 € = 1.349 €“. Ohne Fahrzeugzahl gibt es keine EAL: Die App sagt das, statt 0 € zu zeigen. Dasselbe gilt, wenn kein Luftbild ladbar war („nicht gezählt, Luftbild nicht verfügbar“). Weder die Versicherungssumme noch eine Schätzung aus der Grundstücksfläche ersetzt die Zählung.",
    "Die Vorgaben stammen aus einer PLZ-Schadentabelle zu Preisen von 2025 mit 8.321 Postleitzahlen; ihre Datenquelle ist nicht dokumentiert. Standorte ohne PLZ-Wert nutzen den Mittelwert ihrer Zone: 0,0014, 0,0021, 0,0046, 0,0057, 0,0077 und 0,0116 für die Zonen 1 bis 6. Rund 50 % der Schäden sind klein (2.119 € je Fahrzeug), 40 % mittel (5.621 €) und 10 % groß (13.991 €); das ergibt 4.709 € je beschädigtem Fahrzeug. Ein geändertes λ gilt für die ganze Zone, anstelle der PLZ-Werte, und [kann die EAL senken](parameters#zone-lambda-trap), obwohl du es erhöht hast. Der Wert je Fahrzeug beträgt 25.000 €. Alles lässt sich unter Parameter → Hagel-EAL ändern, und eine Änderung bewertet jeden Standort neu.",
  ],
  fr: [
    "La perte annuelle attendue (EAL) par site est :",
    "N est le nombre de véhicules sur le terrain : votre propre comptage si vous en avez fixé un, sinon celui du détecteur. λ est le nombre de dommages de grêle par véhicule et par an : la valeur du code postal du site ou, si le tableau n’en contient pas, celle de sa zone de grêle. p et S sont la part et le dommage par véhicule des dommages faibles, moyens et forts. Un dommage par véhicule ne dépasse jamais la valeur par véhicule.",
    "Le détail du site affiche le calcul, par exemple « 65 véhicules × 0,00441 dommages par véhicule et par an × 4 709 € = 1 349 € ». Sans nombre de véhicules, il n’y a pas d’EAL : l’application l’indique au lieu d’afficher 0 €. Il en va de même lorsqu’aucune image aérienne n’a pu être chargée (« non compté, image indisponible »). Ni la somme assurée ni une estimation à partir de la surface du terrain ne remplacent le comptage.",
    "Les valeurs par défaut proviennent d’un tableau de sinistres par code postal aux prix de 2025, avec 8 321 codes postaux ; sa source de données n’est pas documentée. Les sites sans valeur pour leur code postal utilisent la moyenne de leur zone : 0,0014, 0,0021, 0,0046, 0,0057, 0,0077 et 0,0116 pour les zones 1 à 6. Environ 50 % des dommages sont faibles (2 119 € par véhicule), 40 % moyens (5 621 €) et 10 % forts (13 991 €), soit 4 709 € par véhicule endommagé. Un λ modifié vaut pour toute la zone, à la place des valeurs par code postal, et [peut faire baisser l’EAL](parameters#zone-lambda-trap) alors que vous l’avez augmenté. La valeur par véhicule est de 25 000 €. Tout se modifie sous Paramètres → EAL grêle, et une modification réévalue chaque site.",
  ],
};

const DETAILS: Section[] = [
  {
    id: "zone-and-eal",
    title: {
      en: "A high zone does not mean a high EAL",
      de: "Eine hohe Zone heißt nicht hohe EAL",
      fr: "Une zone élevée ne signifie pas une EAL élevée",
    },
    body: {
      en: [
        "The zone and the λ of the EAL come from two separate postcode tables. A site in zone 2 can have the same λ as one in zone 6. Use the zone to see where hail is a topic, and the EAL to compare expected losses.",
        "λ is the average damage rate per vehicle in the postcode. It is not a rate for vehicles that stand together in the open on a dealer’s lot, and 1 ÷ λ is not a return period.",
      ],
      de: [
        "Die Zone und das λ der EAL stammen aus zwei getrennten PLZ-Tabellen. Ein Standort in Zone 2 kann dasselbe λ haben wie einer in Zone 6. Nimm die Zone, um zu sehen, wo Hagel ein Thema ist, und die EAL, um erwartete Schäden zu vergleichen.",
        "λ ist die mittlere Schadenrate je Fahrzeug in der Postleitzahl. Es ist keine Rate für Fahrzeuge, die auf einem Händlergelände zusammen im Freien stehen, und 1 ÷ λ ist keine Wiederkehrperiode.",
      ],
      fr: [
        "La zone et le λ de l’EAL proviennent de deux tableaux distincts par code postal. Un site en zone 2 peut avoir le même λ qu’un site en zone 6. Servez-vous de la zone pour voir où la grêle est un sujet, et de l’EAL pour comparer des pertes attendues.",
        "λ est le taux moyen de dommage par véhicule du code postal. Ce n’est pas un taux pour des véhicules réunis en plein air sur un parc de concessionnaire, et 1 ÷ λ n’est pas une période de retour.",
      ],
    },
    more: {
      page: "traceability",
      label: {
        en: "Both tables side by side, with a worked example",
        de: "Beide Tabellen nebeneinander, mit Rechenbeispiel",
        fr: "Les deux tableaux côte à côte, avec un exemple calculé",
      },
    },
  },
  {
    id: "what-changes-what",
    title: { en: "What changes which figure", de: "Was welche Zahl ändert", fr: "Ce qui modifie quel chiffre" },
    body: {
      en: [
        "Not every entry changes the EAL. The table shows what an action does to a site and to the portfolio sums.",
      ],
      de: [
        "Nicht jede Eingabe ändert die EAL. Die Tabelle zeigt, was eine Handlung am Standort und an den Portfoliosummen bewirkt.",
      ],
      fr: [
        "Toute saisie ne modifie pas l’EAL. Le tableau montre l’effet d’une action sur un site et sur les totaux du portefeuille.",
      ],
    },
    table: {
      head: {
        en: ["You do this", "EAL of the site", "Exposure of the site", "Sums and accumulations"],
        de: ["Du machst das", "EAL des Standorts", "Exposure des Standorts", "Summen und Kumulationen"],
        fr: ["Vous faites ceci", "EAL du site", "Exposition du site", "Totaux et cumuls"],
      },
      rows: {
        en: [
          ["Enter or correct the vehicle count", "Changes", "Changes", "Change"],
          ["Edit the boundary", "Changes when other vehicles count", "Changes likewise", "Change likewise"],
          ["Confirm the boundary", "No change", "No change", "No change; the review point closes"],
          ["Change the value per vehicle", "Only below €13,991", "Changes", "Change"],
          ["Change the sum insured", "No change", "Only without a vehicle count", "Only without a vehicle count"],
          ["Change deductible or maximum indemnity", "Net only", "No change", "Net figures only"],
          ["Enter declared vehicles", "No change; a comparison appears", "No change", "No change"],
          ["Review status “Decline”", "No change", "No change", "The site leaves both"],
          ["Review status “With conditions”", "No change", "No change", "No change"],
          ["Answer that hail nets exist", "No change", "No change", "No change"],
          ["AI answer or AI commentary", "No change", "No change", "No change"],
        ],
        de: [
          ["Fahrzeugzahl eintragen oder korrigieren", "Ändert sich", "Ändert sich", "Ändern sich"],
          ["Grenze bearbeiten", "Ändert sich, wenn andere Fahrzeuge zählen", "Ebenso", "Ebenso"],
          ["Grenze bestätigen", "Keine Änderung", "Keine Änderung", "Keine Änderung; der Prüfpunkt ist erledigt"],
          ["Wert je Fahrzeug ändern", "Nur unter 13.991 €", "Ändert sich", "Ändern sich"],
          ["Versicherungssumme ändern", "Keine Änderung", "Nur ohne Fahrzeugzahl", "Nur ohne Fahrzeugzahl"],
          ["Selbstbehalt oder Höchstentschädigung ändern", "Nur netto", "Keine Änderung", "Nur Nettowerte"],
          ["Gemeldete Fahrzeuge eintragen", "Keine Änderung; ein Vergleich erscheint", "Keine Änderung", "Keine Änderung"],
          ["Prüfstatus „Ablehnen“", "Keine Änderung", "Keine Änderung", "Der Standort zählt in beiden nicht mehr"],
          ["Prüfstatus „Mit Auflagen“", "Keine Änderung", "Keine Änderung", "Keine Änderung"],
          ["Antwort, dass Hagelnetze vorhanden sind", "Keine Änderung", "Keine Änderung", "Keine Änderung"],
          ["KI-Antwort oder KI-Kommentar", "Keine Änderung", "Keine Änderung", "Keine Änderung"],
        ],
        fr: [
          ["Saisir ou corriger le nombre de véhicules", "Change", "Change", "Changent"],
          ["Modifier la limite", "Change si d’autres véhicules comptent", "De même", "De même"],
          ["Confirmer la limite", "Inchangée", "Inchangée", "Inchangés ; le point à vérifier est clos"],
          ["Modifier la valeur par véhicule", "Seulement sous 13 991 €", "Change", "Changent"],
          ["Modifier la somme assurée", "Inchangée", "Seulement sans nombre de véhicules", "Seulement sans nombre de véhicules"],
          ["Modifier la franchise ou l’indemnité maximale", "Net uniquement", "Inchangée", "Chiffres nets uniquement"],
          ["Saisir les véhicules déclarés", "Inchangée ; une comparaison s’affiche", "Inchangée", "Inchangés"],
          ["Statut « Refuser »", "Inchangée", "Inchangée", "Le site n’y compte plus"],
          ["Statut « Avec conditions »", "Inchangée", "Inchangée", "Inchangés"],
          ["Répondre que des filets anti-grêle existent", "Inchangée", "Inchangée", "Inchangés"],
          ["Réponse ou commentaire de l’IA", "Inchangée", "Inchangée", "Inchangés"],
        ],
      },
    },
  },
  {
    id: "hail-model",
    title: {
      en: "Optional: an installed hail model",
      de: "Optional: ein installiertes Hagelmodell",
      fr: "En option : un modèle grêle installé",
    },
    body: {
      en: [
        "The app can take the hail EAL from a hail model instead of the tables above. The model is a folder of files that is not shipped with the app. You install it on the dashboard, in the tile “Hail accumulation (storm model)”. Without a model everything on this page applies as described. Versions up to 0.8.1 do not have this function yet.",
        "With a model, λ, the shares p and the loss amounts S all come from the model, for every site in Germany. They replace the postcode values, a licensed provider and your own values under Parameters → Hail EAL. The meaning changes too: λ then counts hail events at the lot per year, and S is the average loss over all vehicles on the lot, including undamaged ones.",
        "The model holds for Germany only. A site without a known German postcode keeps the app’s own values and is left out of the [storm-based accumulation](hail-scenarios#storm-model). After you install, replace or remove a model, the dashboard asks you to recalculate.",
        "These results are screening estimates as well, and their confidence stays capped at 60 %. A model built from public data on private cars probably gives amounts that are too low for dealers, whose vehicles always stand in the open.",
      ],
      de: [
        "Die App kann die Hagel-EAL statt aus den Tabellen oben aus einem Hagelmodell nehmen. Das Modell ist ein Ordner mit Dateien, der nicht mit der App geliefert wird. Du installierst es im Dashboard in der Kachel „Hagelkumulation (Sturmmodell)“. Ohne Modell gilt alles auf dieser Seite wie beschrieben. Versionen bis 0.8.1 haben diese Funktion noch nicht.",
        "Mit einem Modell kommen λ, die Anteile p und die Schadenhöhen S alle aus dem Modell, und zwar für jeden Standort in Deutschland. Sie ersetzen die PLZ-Werte, einen lizenzierten Anbieter und deine eigenen Werte unter Parameter → Hagel-EAL. Auch die Bedeutung ändert sich: λ zählt dann Hagelereignisse am Gelände pro Jahr, und S ist der mittlere Schaden über alle Fahrzeuge auf dem Gelände, auch die unbeschädigten.",
        "Das Modell gilt nur für Deutschland. Ein Standort ohne bekannte deutsche Postleitzahl behält die eigenen Werte der App und zählt in der [Kumulation nach Hagelunwettern](hail-scenarios#storm-model) nicht mit. Nachdem du ein Modell installiert, ersetzt oder entfernt hast, bietet das Dashboard eine Neuberechnung an.",
        "Auch diese Ergebnisse sind Screening-Schätzungen, und ihre Konfidenz bleibt auf 60 % begrenzt. Ein Modell aus öffentlichen Daten über Privatwagen liefert für Händler, deren Fahrzeuge immer im Freien stehen, wahrscheinlich zu niedrige Beträge.",
      ],
      fr: [
        "L’application peut tirer l’EAL grêle d’un modèle grêle au lieu des tableaux ci-dessus. Le modèle est un dossier de fichiers qui n’est pas livré avec l’application. Vous l’installez dans le tableau de bord, dans la tuile « Cumul grêle (modèle de tempêtes) ». Sans modèle, tout ce qui figure sur cette page s’applique tel quel. Les versions jusqu’à 0.8.1 n’ont pas encore cette fonction.",
        "Avec un modèle, λ, les parts p et les dommages S proviennent tous du modèle, pour chaque site en Allemagne. Ils remplacent les valeurs par code postal, un fournisseur sous licence et vos propres valeurs sous Paramètres → EAL grêle. Le sens change aussi : λ compte alors les épisodes de grêle sur le terrain par an, et S est le dommage moyen sur tous les véhicules du terrain, y compris ceux qui sont intacts.",
        "Le modèle ne vaut que pour l’Allemagne. Un site sans code postal allemand connu garde les valeurs propres de l’application et n’entre pas dans le [cumul par orages de grêle](hail-scenarios#storm-model). Après l’installation, le remplacement ou la suppression d’un modèle, le tableau de bord propose un nouveau calcul.",
        "Ces résultats sont eux aussi des estimations de screening, et leur confiance reste plafonnée à 60 %. Un modèle fondé sur des données publiques relatives aux voitures particulières donne probablement des montants trop faibles pour les concessionnaires, dont les véhicules sont toujours en plein air.",
      ],
    },
  },
  {
    id: "calibration",
    title: { en: "Calibration status", de: "Kalibrierungsstatus", fr: "Statut de calibrage" },
    body: {
      en: [
        "The defaults are not confirmed as calibrated, because the data source of the loss table is not documented. The parameters page therefore carries a calibration status: “Default values”, “Own values” once you changed a value, or “Calibrated”, with source and date, when the values were set against loss experience.",
        "The status appears in the site detail, on the dashboard, in every export and in the site report. As long as the values are not calibrated, the confidence of the result is capped at 60 %. Everyone who can open the portfolio can [set the status](parameters#calibration); the app does not check the evidence. Every change of the parameters is logged with the old and the new value.",
      ],
      de: [
        "Die Vorgaben sind nicht als kalibriert bestätigt, weil die Datenquelle der Schadentabelle nicht dokumentiert ist. Die Parameterseite führt deshalb einen Kalibrierungsstatus: „Standardwerte“, „Eigene Werte“, sobald du einen Wert geändert hast, oder „Kalibriert“ mit Quelle und Datum, wenn die Werte an Schadenerfahrung ausgerichtet wurden.",
        "Der Status erscheint im Standortdetail, im Dashboard, in jedem Export und im Standortbericht. Solange die Werte nicht kalibriert sind, ist die Konfidenz des Ergebnisses auf 60 % begrenzt. Den Status kann jede Person [setzen](parameters#calibration), die das Portfolio öffnen kann; die App prüft den Nachweis nicht. Jede Parameteränderung wird mit altem und neuem Wert protokolliert.",
      ],
      fr: [
        "Les valeurs par défaut ne sont pas confirmées comme calibrées, car la source de données du tableau n’est pas documentée. La page des paramètres porte donc un statut de calibrage : « Valeurs par défaut », « Valeurs propres » dès que vous avez modifié une valeur, ou « Calibré », avec source et date, lorsque les valeurs ont été ajustées sur la sinistralité.",
        "Le statut apparaît dans le détail du site, dans le tableau de bord, dans chaque export et dans le rapport de site. Tant que les valeurs ne sont pas calibrées, la confiance du résultat est plafonnée à 60 %. Toute personne qui peut ouvrir le portefeuille peut [fixer le statut](parameters#calibration) ; l’application ne vérifie pas la preuve. Chaque modification des paramètres est consignée avec l’ancienne et la nouvelle valeur.",
      ],
    },
  },
  {
    id: "net",
    title: { en: "Gross and net", de: "Brutto und netto", fr: "Brut et net" },
    body: {
      en: [
        "The EAL is gross. Where a site has a deductible or a maximum indemnity, the app also shows a net figure: for each loss event, the loss minus the deductible, at most the maximum indemnity, worked out for each of the three event sizes. Without both terms, net equals gross.",
        "Example: 100 vehicles at λ = 0.0077 with a deductible of €50,000 and a maximum indemnity of €500,000 give a gross EAL of €3,626 and a net EAL of about €2,548.",
        "The net figure is an approximation. The model knows only small, medium and large damage, nothing in between. It also assumes that hail hits every vehicle on the lot. A deductible per vehicle or in percent, an annual aggregate limit or a limit across the portfolio is not modeled. “Deductible as stated” is shown but not applied. The net figure is not a pricing, reinsurance or claims calculation.",
      ],
      de: [
        "Die EAL ist brutto. Hat ein Standort einen Selbstbehalt oder eine Höchstentschädigung, zeigt die App auch einen Nettowert: je Schadenereignis der Schaden abzüglich Selbstbehalt, höchstens die Höchstentschädigung, gerechnet für jede der drei Ereignisgrößen. Ohne beide Angaben ist netto gleich brutto.",
        "Beispiel: 100 Fahrzeuge bei λ = 0,0077 mit einem Selbstbehalt von 50.000 € und einer Höchstentschädigung von 500.000 € ergeben eine Brutto-EAL von 3.626 € und eine Netto-EAL von rund 2.548 €.",
        "Der Nettowert ist eine Näherung. Das Modell kennt nur kleine, mittlere und große Schäden, nichts dazwischen. Es nimmt außerdem an, dass Hagel alle Fahrzeuge auf dem Gelände trifft. Ein Selbstbehalt je Fahrzeug oder in Prozent, ein Jahreslimit oder ein portfolioweites Limit wird nicht abgebildet. Der „Selbstbehalt laut Angabe“ wird gezeigt, aber nicht abgezogen. Der Nettowert ist keine Preis-, Rückversicherungs- oder Schadenberechnung.",
      ],
      fr: [
        "L’EAL est brute. Lorsqu’un site a une franchise ou une indemnité maximale, l’application affiche aussi un chiffre net : pour chaque sinistre, le dommage moins la franchise, au plus l’indemnité maximale, calculé pour chacune des trois tailles d’épisode. Sans ces deux données, le net est égal au brut.",
        "Exemple : 100 véhicules avec λ = 0,0077, une franchise de 50 000 € et une indemnité maximale de 500 000 € donnent une EAL brute de 3 626 € et une EAL nette d’environ 2 548 €.",
        "Le chiffre net est une approximation. Le modèle ne connaît que des dommages petits, moyens et grands, rien entre les deux. Il suppose aussi que la grêle touche tous les véhicules du site. Une franchise par véhicule ou en pourcentage, une limite annuelle ou une limite à l’échelle du portefeuille n’est pas modélisée. La « Franchise selon indication » est affichée mais pas déduite. Le chiffre net n’est pas un calcul de tarification, de réassurance ni de sinistre.",
      ],
    },
    more: {
      page: "review",
      label: {
        en: "Contract data per site",
        de: "Vertragsdaten je Standort",
        fr: "Données de contrat par site",
      },
    },
  },
  {
    id: "snapshot",
    title: {
      en: "The count is a snapshot",
      de: "Die Zählung ist eine Momentaufnahme",
      fr: "Le comptage est un instantané",
    },
    body: {
      en: [
        "N comes from one aerial image. Where a site’s image series was scanned, the EAL detail also shows the EAL at the lowest, the median and the highest count of the archived images, and it says when the current count lies more than 30 % above or below the usual stock.",
        "The figure itself, the exposure and all portfolio sums keep the current count.",
      ],
      de: [
        "N stammt aus einem einzigen Luftbild. Ist die Bildreihe eines Standorts gescannt, zeigt das EAL-Detail auch die EAL bei der niedrigsten, der mittleren und der höchsten Zählung der archivierten Bilder und sagt, wenn die aktuelle Zählung mehr als 30 % über oder unter dem üblichen Bestand liegt.",
        "Der Wert selbst, das Exposure und alle Portfoliosummen behalten die aktuelle Zählung.",
      ],
      fr: [
        "N provient d’une seule image aérienne. Si la série d’images d’un site a été analysée, le détail de l’EAL montre aussi l’EAL au comptage le plus bas, médian et le plus élevé des images archivées, et signale lorsque le comptage actuel se situe à plus de 30 % au-dessus ou en dessous du stock habituel.",
        "Le chiffre lui-même, l’exposition et toutes les sommes du portefeuille gardent le comptage actuel.",
      ],
    },
    more: {
      page: "stock-over-time",
      label: { en: "Stock over time", de: "Bestand über die Zeit", fr: "Stock dans le temps" },
    },
  },
  {
    id: "hail-history",
    title: {
      en: "Observed hail: context only",
      de: "Beobachteter Hagel: nur Kontext",
      fr: "Grêle observée : contexte uniquement",
    },
    body: {
      en: [
        "The site detail shows how often hail was observed at the nearest stations of the Deutscher Wetterdienst, up to three within 30 km. These are point observations, and most stations stopped recording them around 2011.",
        "“Radar hail cells (DWD)” on the map collects storm cells with hail from the weather service’s radar tracking. The service publishes only the last 48 hours, so the archive starts when you first use it. A cell over a site does not prove hail on the lot.",
        "Both are context for the underwriter and never enter the score or the EAL.",
      ],
      de: [
        "Das Standortdetail zeigt, wie oft an den nächstgelegenen Stationen des Deutschen Wetterdienstes Hagel beobachtet wurde, bis zu drei im Umkreis von 30 km. Das sind Punktbeobachtungen, und die meisten Stationen haben sie um 2011 eingestellt.",
        "„Radar-Hagelzellen (DWD)“ auf der Karte sammelt Gewitterzellen mit Hagel aus der Radar-Zellverfolgung des Wetterdienstes. Der Dienst stellt nur die letzten 48 Stunden bereit; das Archiv beginnt also mit der ersten Nutzung. Eine Zelle über einem Standort beweist keinen Hagel auf dem Gelände.",
        "Beides ist Kontext für das Underwriting und fließt nie in Score oder EAL ein.",
      ],
      fr: [
        "Le détail du site indique la fréquence de la grêle observée aux stations les plus proches du Deutscher Wetterdienst, jusqu’à trois dans un rayon de 30 km. Ce sont des observations ponctuelles, et la plupart des stations ont cessé de les relever vers 2011.",
        "« Cellules de grêle radar (DWD) » sur la carte collecte les cellules orageuses avec grêle issues du suivi radar du service météorologique. Le service ne publie que les 48 dernières heures ; l’archive commence donc à la première utilisation. Une cellule au-dessus d’un site ne prouve pas la grêle sur le terrain.",
        "Les deux servent de contexte au souscripteur et n’entrent jamais dans le score ni dans l’EAL.",
      ],
    },
    more: {
      page: "hail-scenarios",
      label: {
        en: "Accumulations and hail scenarios",
        de: "Kumulationen und Hagelszenarien",
        fr: "Cumuls et scénarios de grêle",
      },
    },
  },
];

const LIMITS_TITLE: Localized = { en: "Limitations", de: "Grenzen", fr: "Limites" };

const RISK_MODEL_LINK: Localized = {
  en: "the risk model",
  de: "Risikomodell (auf Englisch)",
  fr: "modèle de risque (en anglais)",
};

function limitations(lang: Lang): React.ReactNode {
  const link = <A href={repoFile("docs/risk-model.md")}>{RISK_MODEL_LINK[lang]}</A>;
  if (lang === "de")
    return (
      <>
        Die Ergebnisse sind <strong>Screening-Schätzungen</strong>, keine technische, rechtliche,
        tarifliche oder versicherungstechnische Entscheidung. Frequenz und Schadenhöhe sind
        Standardwerte ohne dokumentierte Datenquelle, bis sie an Schadenerfahrung kalibriert sind. Die Zonen beschreiben eine
        regionale Gefährdung und haben keine eigene Wiederkehrperiode. Jedes gezählte Fahrzeug gilt
        als im Freien stehend; temporäre Abdeckungen und vor einem Unwetter umgestellte Fahrzeuge
        werden nicht abgebildet. Quellen und Grenzen: {link}.
      </>
    );
  if (lang === "fr")
    return (
      <>
        Les résultats sont des <strong>estimations de screening</strong>, et non une décision
        technique, juridique, tarifaire ou d’assurance. La fréquence et le dommage sont des valeurs
        par défaut sans source documentée tant qu’ils ne sont pas calibrés sur la sinistralité. Les zones décrivent un
        aléa régional et n’ont pas de période de retour propre. Chaque véhicule compté est
        considéré comme en plein air ; les protections temporaires et les véhicules déplacés avant
        un orage ne sont pas modélisés. Sources et limites : {link}.
      </>
    );
  return (
    <>
      Results are <strong>screening estimates</strong>, not an engineering, legal, tariff or
      insurance decision. The frequency and loss values are defaults without a documented data source until they are calibrated
      against loss experience. The zones describe a regional hazard and carry no return period of
      their own. Every counted vehicle is treated as standing in the open; temporary covers and
      vehicles moved before a storm are not modeled. For sources and limitations see {link}.
    </>
  );
}

function hailModelPage(lang: Lang): React.ReactNode {
  const [lead, symbols, example, defaults] = EAL_TEXT[lang];
  return (
    <>
      <p>{INTRO[lang]}</p>
      <Sections sections={SCORE} lang={lang} />
      <section>
        <H2 id="expected-annual-loss">{EAL_TITLE[lang]}</H2>
        <p className="mt-4">{rich(lead)}</p>
        <div className="mt-4">
          <CodeBlock code={EAL_FORMULA} plain />
        </div>
        <p className="text-muted-foreground mt-4">{rich(symbols)}</p>
        <p className="text-muted-foreground mt-4">{rich(example)}</p>
        <p className="text-muted-foreground mt-4">{rich(defaults)}</p>
      </section>
      <Sections sections={DETAILS} lang={lang} />
      <H2 id="limitations">{LIMITS_TITLE[lang]}</H2>
      <Callout>{limitations(lang)}</Callout>
    </>
  );
}

export const HAIL_MODEL_PAGE: Localized<React.ReactNode> = {
  en: hailModelPage("en"),
  de: hailModelPage("de"),
  fr: hailModelPage("fr"),
};

const SCENARIOS: Section[] = [
  {
    id: "accumulations",
    title: { en: "Accumulations", de: "Kumulationen", fr: "Cumuls" },
    body: {
      en: [
        "One storm can hit several sites. The app therefore groups sites that lie close together into accumulations: two sites belong together when they are at most 10 km apart (the radius is a [parameter](parameters#portfolio-scenarios)). An accumulation has at least two sites.",
        "Neighbors chain. If A is near B and B is near C, all three form one accumulation, even when A and C are far apart. An accumulation can therefore be much larger than the radius.",
        "Existing business, new business and sites without a business type all count. A site with the review status “Decline” does not: it is in no accumulation and does not link others. “With conditions” counts in full.",
      ],
      de: [
        "Ein Unwetter kann mehrere Standorte treffen. Die App fasst deshalb nah beieinander liegende Standorte zu Kumulationen zusammen: Zwei Standorte gehören zusammen, wenn sie höchstens 10 km auseinander liegen (der Radius ist ein [Parameter](parameters#portfolio-scenarios)). Eine Kumulation hat mindestens zwei Standorte.",
        "Nachbarn verketten sich. Liegt A nahe B und B nahe C, bilden alle drei eine Kumulation, auch wenn A und C weit auseinander liegen. Eine Kumulation kann also deutlich größer sein als der Radius.",
        "Bestandsgeschäft, Neugeschäft und Standorte ohne Geschäftsart zählen alle mit. Ein Standort mit dem Prüfstatus „Ablehnen“ nicht: Er steht in keiner Kumulation und verbindet keine anderen. „Mit Auflagen“ zählt voll.",
      ],
      fr: [
        "Un même orage peut toucher plusieurs sites. L’application regroupe donc les sites proches en cumuls : deux sites vont ensemble s’ils sont distants d’au plus 10 km (le rayon est un [paramètre](parameters#portfolio-scenarios)). Un cumul compte au moins deux sites.",
        "Les voisins s’enchaînent. Si A est proche de B et B proche de C, les trois forment un cumul, même si A et C sont éloignés. Un cumul peut donc être bien plus étendu que le rayon.",
        "Le portefeuille existant, les affaires nouvelles et les sites sans type d’affaire comptent tous. Un site au statut « Refuser » ne compte pas : il n’est dans aucun cumul et n’en relie pas d’autres. « Avec conditions » compte entièrement.",
      ],
    },
    figure: {
      shot: "accumulation-map",
      caption: {
        en: "Eight sites around Munich form one accumulation. The circle shows where it lies and how far it reaches. Background map: basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0.",
        de: "Acht Standorte rund um München bilden eine Kumulation. Der Kreis zeigt, wo sie liegt und wie weit sie reicht. Hintergrundkarte: basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0.",
        fr: "Huit sites autour de Munich forment un cumul. Le cercle montre où il se trouve et jusqu’où il s’étend. Fond de carte : basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0.",
      },
      legend: {
        en: [
          "The circle around all sites of the accumulation. It is a drawing aid, not the reach of a storm.",
          "A single site with its hail zone.",
          "Two sites close together. Zoom in to separate them.",
          "The layer “Accumulation clusters” is switched on here.",
        ],
        de: [
          "Der Kreis um alle Standorte der Kumulation. Er ist eine Zeichenhilfe, nicht der Wirkradius eines Unwetters.",
          "Ein einzelner Standort mit seiner Hagelzone.",
          "Zwei eng benachbarte Standorte. Zoome hinein, um sie zu trennen.",
          "Hier ist die Ebene „Kumulationen“ eingeschaltet.",
        ],
        fr: [
          "Le cercle autour de tous les sites du cumul. C’est une aide visuelle, pas la portée d’un orage.",
          "Un site isolé avec sa zone de grêle.",
          "Deux sites très proches. Zoomez pour les séparer.",
          "La couche « Clusters de cumul » s’active ici.",
        ],
      },
    },
  },
  {
    id: "accumulation-example",
    title: { en: "Reading an accumulation: an example", de: "Eine Kumulation lesen: ein Beispiel", fr: "Lire un cumul : un exemple" },
    body: {
      en: [
        "The dashboard card “Largest accumulations” lists each accumulation under the name of its largest site. Click a row to see its sites. The example is the accumulation from the map above; names and contract data are made up.",
        "The sites in Haar and Oberhaching are 13.3 km apart and still belong together, because the site in Höhenkirchen-Siegertsbrunn lies within 10 km of both. The whole group extends over 17.3 km.",
        "The “Loss scenario 15 %” is the exposure times a fixed damage rate: €17,255,000 × 15 % = €2,588,250. It is a what-if figure, not a PML from a catastrophe model.",
      ],
      de: [
        "Die Dashboard-Karte „Größte Kumulationen“ führt jede Kumulation unter dem Namen ihres größten Standorts. Klicke eine Zeile an, um ihre Standorte zu sehen. Das Beispiel ist die Kumulation von der Karte oben; Namen und Vertragsdaten sind erfunden.",
        "Die Standorte in Haar und Oberhaching liegen 13,3 km auseinander und gehören trotzdem zusammen, weil der Standort in Höhenkirchen-Siegertsbrunn zu beiden weniger als 10 km entfernt ist. Die ganze Gruppe reicht über 17,3 km.",
        "Das „Schadenszenario 15 %“ ist das Exposure mal einen festen Schadensatz: 17.255.000 € × 15 % = 2.588.250 €. Das ist eine Was-wäre-wenn-Zahl, kein PML aus einem Katastrophenmodell.",
      ],
      fr: [
        "La carte « Plus grands cumuls » du tableau de bord liste chaque cumul sous le nom de son plus grand site. Cliquez sur une ligne pour voir ses sites. L’exemple est le cumul de la carte ci-dessus ; noms et données de contrat sont fictifs.",
        "Les sites de Haar et d’Oberhaching sont distants de 13,3 km et vont pourtant ensemble, car le site de Höhenkirchen-Siegertsbrunn se trouve à moins de 10 km des deux. Le groupe entier s’étend sur 17,3 km.",
        "Le scénario à 15 % est l’exposition multipliée par un taux de dommage fixe : 17 255 000 € × 15 % = 2 588 250 €. C’est un chiffre hypothétique, pas un PML issu d’un modèle catastrophe.",
      ],
    },
    figure: {
      shot: "accumulation-table",
      caption: {
        en: "The same accumulation on the dashboard, opened to its sites.",
        de: "Dieselbe Kumulation im Dashboard, aufgeklappt bis zu ihren Standorten.",
        fr: "Le même cumul dans le tableau de bord, ouvert jusqu’à ses sites.",
      },
      legend: {
        en: [
          "How many accumulations there are, and the radius in use.",
          "Extent: the greatest distance between two sites of the group.",
          "Share of the underwriting capacity used, what is free and how much is new business.",
          "Sum of the EAL of all sites.",
          "Loss scenario: the exposure of the group times the damage rate in the header, gross.",
          "One site of the group with its own count, exposure, EAL and zone.",
        ],
        de: [
          "Wie viele Kumulationen es gibt und welcher Radius gilt.",
          "Ausdehnung: der größte Abstand zweier Standorte der Gruppe.",
          "Belegter Anteil der Zeichnungskapazität, was frei ist und wie viel Neugeschäft ist.",
          "Summe der EAL aller Standorte.",
          "Schadenszenario: das Exposure der Gruppe mal dem Schadensatz im Spaltenkopf, brutto.",
          "Ein Standort der Gruppe mit eigener Zählung, Exposure, EAL und Zone.",
        ],
        fr: [
          "Le nombre de cumuls et le rayon utilisé.",
          "Étendue : la plus grande distance entre deux sites du groupe.",
          "Part utilisée de la capacité de souscription, ce qui reste libre et la part d’affaires nouvelles.",
          "Somme des EAL de tous les sites.",
          "Scénario de sinistre : l’exposition du groupe multipliée par le taux de dommage de l’en-tête, brut.",
          "Un site du groupe avec son comptage, son exposition, son EAL et sa zone.",
        ],
      },
    },
  },
  {
    id: "storm-model",
    title: {
      en: "Accumulation by hailstorms",
      de: "Kumulation nach Hagelunwettern",
      fr: "Cumul par orages de grêle",
    },
    body: {
      en: [
        "With an [installed hail model](hail-model#hail-model) the dashboard also groups the existing business by the storms that hit it, not only by distance. The tile “Hail accumulation (storm model)” runs the sites through a catalogue of simulated hailstorms. Sites that mostly the same storms hit form a cluster.",
        "It shows the expected loss per year, the largest hailstorm and the loss of a year once in 200 years, all net of deductible and maximum indemnity. Each site of new business is then checked on its own against the existing business: red means high hail hazard and high accumulation, amber one of the two, green neither.",
        "The first calculation of a large portfolio can take minutes. Declined sites and sites without a known German postcode do not count. The classes are relative to your portfolio, not fixed amounts in euros, and no underwriting or pricing decision.",
      ],
      de: [
        "Mit einem [installierten Hagelmodell](hail-model#hail-model) gruppiert das Dashboard das Bestandsgeschäft auch nach den Unwettern, die es treffen, nicht nur nach Entfernung. Die Kachel „Hagelkumulation (Sturmmodell)“ lässt die Standorte einen Katalog simulierter Hagelunwetter durchlaufen. Standorte, die überwiegend dieselben Unwetter treffen, bilden ein Cluster.",
        "Sie zeigt den erwarteten Schaden pro Jahr sowie das größte Hagelunwetter und den Schaden eines Jahres einmal in 200 Jahren, alles nach Selbstbehalt und Höchstentschädigung. Jeder Standort im Neugeschäft wird dann einzeln gegen das Bestandsgeschäft geprüft: Rot heißt hohe Hagelgefährdung und hohe Kumulation, gelb eines von beiden, grün keines.",
        "Die erste Berechnung eines großen Portfolios kann Minuten dauern. Abgelehnte Standorte und Standorte ohne bekannte deutsche Postleitzahl zählen nicht mit. Die Klassen sind relativ zu deinem Portfolio, keine festen Euro-Grenzen, und keine Zeichnungs- oder Preisentscheidung.",
      ],
      fr: [
        "Avec un [modèle grêle installé](hail-model#hail-model), le tableau de bord regroupe aussi le portefeuille existant selon les orages qui le touchent, et pas seulement selon la distance. La tuile « Cumul grêle (modèle de tempêtes) » soumet les sites à un catalogue d’orages de grêle simulés. Les sites touchés pour l’essentiel par les mêmes orages forment un cluster.",
        "Elle montre la perte attendue par an ainsi que le plus grand orage de grêle et la perte d’une année une fois en 200 ans, le tout après franchise et indemnité maximale. Chaque site des affaires nouvelles est ensuite examiné seul face au portefeuille existant : rouge signifie aléa grêle élevé et cumul élevé, orange l’un des deux, vert aucun.",
        "Le premier calcul d’un grand portefeuille peut prendre plusieurs minutes. Les sites refusés et les sites sans code postal allemand connu ne comptent pas. Les classes sont relatives à votre portefeuille, sans seuils fixes en euros, et ne constituent pas une décision de souscription ni de tarification.",
      ],
    },
  },
  {
    id: "capacity",
    title: {
      en: "Underwriting capacity",
      de: "Zeichnungskapazität",
      fr: "Capacité de souscription",
    },
    body: {
      en: [
        "You can set a capacity per accumulation (the reinsurance threshold, €50 million by default) and per hail zone (none by default). The app then shows how much is used, what is left or exceeded and which part is new business: free below 50 %, half used or more from 50 %, exhausted from 100 %.",
        "The table works through the Munich example, where two of the eight sites are new business. In the site detail the app does the same for a single site: how much is used with it, how much without it, and whether it links accumulations that would otherwise be separate.",
        "To test a decision, set a site to “Decline” and look at the accumulation again. The status can be changed back at any time.",
      ],
      de: [
        "Du kannst eine Kapazität je Kumulation (die Rückversicherungs-Schwelle, ab Werk 50 Mio. €) und je Hagelzone (ab Werk keine) festlegen. Die App zeigt dann, wie viel belegt ist, was übrig oder überschritten ist und welcher Teil Neugeschäft ist: frei unter 50 %, zur Hälfte oder mehr belegt ab 50 %, ausgeschöpft ab 100 %.",
        "Die Tabelle rechnet das Münchner Beispiel durch, in dem zwei der acht Standorte Neugeschäft sind. Im Standortdetail macht die App dasselbe für einen einzelnen Standort: wie viel mit ihm belegt ist, wie viel ohne ihn und ob er sonst getrennte Kumulationen verbindet.",
        "Um eine Entscheidung zu testen, setze einen Standort auf „Ablehnen“ und sieh dir die Kumulation wieder an. Den Status kannst du jederzeit zurückändern.",
      ],
      fr: [
        "Vous pouvez fixer une capacité par cumul (le seuil de réassurance, 50 millions d’euros par défaut) et par zone de grêle (aucune par défaut). L’application montre alors la part utilisée, ce qui reste ou est dépassé et la part d’affaires nouvelles : libre sous 50 %, utilisée à moitié ou plus à partir de 50 %, épuisée à partir de 100 %.",
        "Le tableau déroule l’exemple de Munich, où deux des huit sites sont des affaires nouvelles. Dans le détail du site, l’application fait de même pour un seul site : part utilisée avec lui, sans lui, et s’il relie des cumuls autrement séparés.",
        "Pour tester une décision, mettez un site sur « Refuser » et regardez à nouveau le cumul. Le statut peut être rétabli à tout moment.",
      ],
    },
    table: {
      head: {
        en: ["Situation", "Exposure", "Used of €50 million", "Free"],
        de: ["Situation", "Exposure", "Belegt von 50 Mio. €", "Frei"],
        fr: ["Situation", "Exposition", "Utilisé sur 50 millions d’euros", "Libre"],
      },
      rows: {
        en: [
          ["Existing business only (6 sites)", "€14,665,000", "29 %", "€35,335,000"],
          ["Plus Oberhaching C (new)", "€16,387,000", "33 %", "€33,613,000"],
          ["Plus Oberhaching F (new)", "€17,255,000", "35 %", "€32,745,000"],
          ["All 8 sites with a capacity of €15 million", "€17,255,000", "115 %", "€2,255,000 over"],
        ],
        de: [
          ["Nur Bestandsgeschäft (6 Standorte)", "14.665.000 €", "29 %", "35.335.000 €"],
          ["Dazu Oberhaching C (neu)", "16.387.000 €", "33 %", "33.613.000 €"],
          ["Dazu Oberhaching F (neu)", "17.255.000 €", "35 %", "32.745.000 €"],
          ["Alle 8 Standorte bei 15 Mio. € Kapazität", "17.255.000 €", "115 %", "2.255.000 € darüber"],
        ],
        fr: [
          ["Portefeuille existant seul (6 sites)", "14 665 000 €", "29 %", "35 335 000 €"],
          ["Avec Oberhaching C (nouveau)", "16 387 000 €", "33 %", "33 613 000 €"],
          ["Avec Oberhaching F (nouveau)", "17 255 000 €", "35 %", "32 745 000 €"],
          ["Les 8 sites avec une capacité de 15 millions d’euros", "17 255 000 €", "115 %", "2 255 000 € de trop"],
        ],
      },
    },
    after: {
      en: [
        "A capacity is an organizational limit you set. It changes no score and no EAL, and it is a limit on exposure, not on loss: deductibles, maximum indemnities and existing reinsurance are not deducted.",
      ],
      de: [
        "Eine Kapazität ist eine organisatorische Grenze, die du festlegst. Sie ändert keinen Score und keine EAL und begrenzt das Exposure, nicht den Schaden: Selbstbehalte, Höchstentschädigungen und bestehende Rückversicherung werden nicht abgezogen.",
      ],
      fr: [
        "Une capacité est une limite d’organisation que vous fixez. Elle ne change ni score ni EAL et limite l’exposition, pas le sinistre : franchises, indemnités maximales et réassurance existante ne sont pas déduites.",
      ],
    },
  },
  {
    id: "notices",
    title: {
      en: "Underwriting notices",
      de: "Underwriting-Hinweise",
      fr: "Notes de souscription",
    },
    body: {
      en: [
        "Notices follow fixed rules. They are screening hints: a request to look, not a decline and not a price. They appear in three places, and the rules differ slightly.",
        "The dashboard tile “Review notes” uses the thresholds from the [parameters](parameters#review-notes). The site detail and the review queue have some rules of their own: they flag a high hail risk from zone 4, whatever threshold you set, and only they compare the exposure with the maximum indemnity.",
        "A site in zone 4 can therefore be in the review queue and still have no critical note on the dashboard.",
      ],
      de: [
        "Hinweise folgen festen Regeln. Es sind Screening-Hinweise: eine Bitte hinzusehen, keine Ablehnung und kein Preis. Sie erscheinen an drei Stellen, und die Regeln unterscheiden sich leicht.",
        "Die Dashboard-Kachel „Prüfhinweise“ nutzt die Schwellen aus den [Parametern](parameters#review-notes). Standortdetail und Prüfliste haben einige eigene Regeln: Sie melden ein hohes Hagelrisiko ab Zone 4, egal welche Schwelle du setzt, und nur sie vergleichen das Exposure mit der Höchstentschädigung.",
        "Ein Standort in Zone 4 kann deshalb in der Prüfliste stehen und im Dashboard trotzdem keinen kritischen Hinweis haben.",
      ],
      fr: [
        "Les notes suivent des règles fixes. Ce sont des indications de présélection : une invitation à regarder, ni un refus ni un prix. Elles apparaissent à trois endroits, et les règles diffèrent légèrement.",
        "La tuile « Points à vérifier » du tableau de bord utilise les seuils des [paramètres](parameters#review-notes). Le détail du site et la file de vérification ont quelques règles propres : ils signalent un risque de grêle élevé à partir de la zone 4, quel que soit votre seuil, et eux seuls comparent l’exposition à l’indemnité maximale.",
        "Un site en zone 4 peut donc figurer dans la file de vérification sans avoir de note critique dans le tableau de bord.",
      ],
    },
    table: {
      head: {
        en: ["Point", "Dashboard tile “Review notes”", "Site detail and review queue"],
        de: ["Punkt", "Dashboard-Kachel „Prüfhinweise“", "Standortdetail und Prüfliste"],
        fr: ["Point", "Tuile « Points à vérifier »", "Détail du site et file de vérification"],
      },
      rows: {
        en: [
          ["Hail zone", "Critical from zone 5", "“High hail risk” from zone 4"],
          ["Accumulation of two or more sites", "Critical from €50 million; “Check – data mostly estimated” when more than half of the exposure is estimated", "From €50 million"],
          ["Maximum indemnity", "Not shown", "Reached when the exposure is at 100 % or more; nearly reached from 70 %, in the site detail only. The whole exposure is compared, not a loss"],
          ["Underwriting capacity", "Not shown", "Exhausted at 100 % or more"],
          ["Share of the EAL", "From 20 % of the portfolio EAL, once at least five sites and half of the analyzed sites have a count", "Not shown"],
          ["Parking spaces over capacity", "More vehicles than the lot has room for", "Not shown"],
          ["Lot boundary", "Confidence of 30 % or less", "Every boundary marked “Check boundary”"],
          ["Vehicle count", "0 vehicles detected, or no image could be loaded", "No image could be loaded"],
          ["Aerial image", "Not shown", "“Aerial image outdated”"],
          ["Hail zone only estimated", "Every site without a postcode zone", "Marked at the zone; no point in the queue"],
        ],
        de: [
          ["Hagelzone", "Kritisch ab Zone 5", "„Hohes Hagelrisiko“ ab Zone 4"],
          ["Kumulation aus zwei oder mehr Standorten", "Kritisch ab 50 Mio. €; „Prüfen – Datenbasis geschätzt“, wenn mehr als die Hälfte des Exposures geschätzt ist", "Ab 50 Mio. €"],
          ["Höchstentschädigung", "Nicht gezeigt", "Erreicht, wenn das Exposure bei 100 % oder mehr liegt; fast erreicht ab 70 %, nur im Standortdetail. Verglichen wird das ganze Exposure, kein Schaden"],
          ["Zeichnungskapazität", "Nicht gezeigt", "Ausgeschöpft ab 100 %"],
          ["Anteil an der EAL", "Ab 20 % der Portfolio-EAL, sobald mindestens fünf Standorte und die Hälfte der analysierten eine Zählung haben", "Nicht gezeigt"],
          ["Stellplätze überbelegt", "Mehr Fahrzeuge, als das Gelände Platz hat", "Nicht gezeigt"],
          ["Grundstücksgrenze", "Sicherheit von 30 % oder weniger", "Jede Grenze mit „Grenze prüfen“"],
          ["Fahrzeugzahl", "0 Fahrzeuge erkannt, oder kein Bild war ladbar", "Kein Bild war ladbar"],
          ["Luftbild", "Nicht gezeigt", "„Luftbild veraltet“"],
          ["Hagelzone nur geschätzt", "Jeder Standort ohne PLZ-Zone", "An der Zone markiert; kein Punkt in der Prüfliste"],
        ],
        fr: [
          ["Zone de grêle", "Critique à partir de la zone 5", "« Risque de grêle élevé » à partir de la zone 4"],
          ["Cumul de deux sites ou plus", "Critique à partir de 50 millions d’euros ; « À vérifier – données estimées » si plus de la moitié de l’exposition est estimée", "À partir de 50 millions d’euros"],
          ["Indemnité maximale", "Non affichée", "Atteinte lorsque l’exposition est à 100 % ou plus ; presque atteinte à partir de 70 %, dans le détail du site seulement. C’est l’exposition entière qui est comparée, pas un sinistre"],
          ["Capacité de souscription", "Non affichée", "Épuisée à partir de 100 %"],
          ["Part de l’EAL", "À partir de 20 % de l’EAL du portefeuille, dès qu’au moins cinq sites et la moitié des sites analysés ont un comptage", "Non affichée"],
          ["Places de stationnement en surcapacité", "Plus de véhicules que le terrain ne peut en accueillir", "Non affichée"],
          ["Limite du terrain", "Confiance de 30 % ou moins", "Chaque limite portant « Vérifier la limite »"],
          ["Nombre de véhicules", "0 véhicule détecté, ou aucune image n’a pu être chargée", "Aucune image n’a pu être chargée"],
          ["Image aérienne", "Non affichée", "« Image aérienne ancienne »"],
          ["Zone de grêle seulement estimée", "Chaque site sans zone par code postal", "Signalée à côté de la zone ; pas de point dans la file"],
        ],
      },
    },
  },
  {
    id: "scenarios",
    title: {
      en: "Hail scenarios on the map",
      de: "Hagelszenarien auf der Karte",
      fr: "Scénarios de grêle sur la carte",
    },
    body: {
      en: [
        "“Hail scenarios” in the layer panel plays a storm over the portfolio and adds up what it would cost. A storm can be generated by the app, drawn on the map from a start point or along a line, or come from real data.",
        "For a generated storm you set the strength (“Moderate”: hail in a swath up to 6 km wide, “Severe”: large hail, 10 km, “Extreme”: large hail, 16 km), the direction, the speed (20 to 90 km/h) and the duration (30 to 240 minutes). A storm day holds one to twelve storms. Changing a setting changes the same storm at once; “Roll again” draws a new one.",
        "A site counts as hit when the storm passes within its reach (1 km by default). The loss is the site’s exposure times the damage rate of the hail class: 30 % for large hail, 15 % for hail and 5 % for a mixture of rain and hail by default. The event card plays the storm, marks when each site is hit and lists the sites by time or by loss.",
        "The totals count existing business only. The card says how many new-business sites the storm also reached; “Include new business” under “Details” adds them. The “Gross loss” does not deduct contract terms: deductibles and maximum indemnities are not deducted.",
      ],
      de: [
        "„Hagel-Szenarien“ im Ebenen-Panel spielt ein Unwetter über dem Portfolio ab und rechnet zusammen, was es kosten würde. Ein Unwetter kann von der App erzeugt, auf der Karte von einem Startpunkt aus oder entlang einer Linie gezeichnet werden oder aus echten Daten stammen.",
        "Für ein erzeugtes Unwetter stellst du die Stärke ein („Mäßig“: Hagel in einem bis zu 6 km breiten Streifen, „Schwer“: großer Hagel, 10 km, „Extrem“: großer Hagel, 16 km), die Zugrichtung, die Geschwindigkeit (20 bis 90 km/h) und die Dauer (30 bis 240 Minuten). Ein Unwettertag enthält ein bis zwölf Unwetter. Eine geänderte Einstellung ändert sofort dasselbe Unwetter; „Neu würfeln“ zieht ein neues.",
        "Ein Standort gilt als getroffen, wenn das Unwetter innerhalb des Wirkradius vorbeizieht (ab Werk 1 km). Der Schaden ist das Exposure des Standorts mal den Schadensatz der Hagelklasse: ab Werk 30 % bei großem Hagel, 15 % bei Hagel und 5 % bei einem Gemisch aus Regen und Hagel. Die Ereigniskarte spielt das Unwetter ab, markiert, wann welcher Standort getroffen wird, und listet die Standorte nach Zeit oder Schaden.",
        "Die Summen zählen nur Bestandsgeschäft. Die Karte nennt, wie viele Standorte im Neugeschäft das Unwetter außerdem erreicht hat; „Neugeschäft einbeziehen“ unter „Details“ nimmt sie dazu. Der „Schaden brutto“ berücksichtigt keine Vertragsbedingungen: Selbstbehalte und Höchstentschädigungen sind nicht abgezogen.",
      ],
      fr: [
        "« Scénarios de grêle » dans le panneau des calques fait passer un orage sur le portefeuille et additionne ce qu’il coûterait. Un orage peut être généré par l’application, dessiné sur la carte à partir d’un point de départ ou le long d’une ligne, ou provenir de données réelles.",
        "Pour un orage généré, vous réglez l’intensité (« Modérée » : grêle sur une bande jusqu’à 6 km de large, « Forte » : grosse grêle, 10 km, « Extrême » : grosse grêle, 16 km), la direction, la vitesse (20 à 90 km/h) et la durée (30 à 240 minutes). Une journée d’orages compte de un à douze orages. Modifier un réglage modifie aussitôt le même orage ; « Relancer » en tire un nouveau.",
        "Un site est considéré comme touché lorsque l’orage passe dans sa portée (1 km par défaut). La perte est l’exposition du site multipliée par le taux de dommage de la classe de grêle : par défaut 30 % pour la grosse grêle, 15 % pour la grêle et 5 % pour un mélange de pluie et de grêle. La fiche d’événement rejoue l’orage, marque le moment où chaque site est touché et liste les sites par heure ou par perte.",
        "Les totaux ne comptent que le portefeuille existant. La fiche indique combien de sites en affaires nouvelles l’orage a aussi atteints ; « Inclure les affaires nouvelles » sous « Détails » les ajoute. La « Perte brute » ne tient pas compte du contrat : franchises et indemnités maximales ne sont pas déduites.",
      ],
    },
  },
  {
    id: "least-favorable-track",
    title: {
      en: "“Least favorable track”",
      de: "„Ungünstigste Zugbahn“",
      fr: "« Trajectoire la plus défavorable »",
    },
    figure: {
      shot: "hail-scenario",
      caption: {
        en: "The least favorable track over the Munich example at the strength “Severe”. It reaches five sites of existing business with €14.4 million of exposure. At a damage rate of 30 % the loss is €4.3 million gross. Two new-business sites were reached too and are not counted. Made-up contract data. Background map: basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0.",
        de: "Die ungünstigste Zugbahn über dem Münchner Beispiel bei der Stärke „Schwer“. Sie erreicht fünf Standorte im Bestandsgeschäft mit 14,4 Mio. € Exposure. Bei 30 % Schadensatz sind das 4,3 Mio. € Schaden brutto. Zwei Standorte im Neugeschäft wurden ebenfalls erreicht und zählen nicht mit. Vertragsdaten erfunden. Hintergrundkarte: basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0.",
        fr: "La trajectoire la plus défavorable sur l’exemple de Munich avec l’intensité « Forte ». Elle atteint cinq sites du portefeuille existant, soit 14,4 millions d’euros d’exposition. Avec un taux de dommage de 30 %, la perte brute est de 4,3 millions d’euros. Deux sites en affaires nouvelles sont aussi atteints et ne sont pas comptés. Données de contrat fictives. Fond de carte : basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0.",
      },
      legend: {
        en: [
          "How the path is chosen: across the portfolio, from a start point or along a line.",
          "Strength, with cell width and damage rate below it.",
          "Searches the track that costs your portfolio most.",
          "The course of the storm; the red marks show when sites are hit.",
          "Sites reached, their exposure and the gross loss. Below: new business that was reached but not counted.",
          "The track on the map with the storm cell at its end.",
        ],
        de: [
          "Wie der Weg gewählt wird: über das Portfolio, ab einem Startpunkt oder entlang einer Linie.",
          "Stärke, darunter Zellbreite und Schadensatz.",
          "Sucht die Zugbahn, die dein Portfolio am meisten kostet.",
          "Der Ablauf des Unwetters; die roten Striche zeigen, wann Standorte getroffen werden.",
          "Getroffene Standorte, ihr Exposure und der Schaden brutto. Darunter: Neugeschäft, das erreicht, aber nicht gezählt wurde.",
          "Die Zugbahn auf der Karte mit der Hagelzelle an ihrem Ende.",
        ],
        fr: [
          "Le choix du trajet : à travers le portefeuille, depuis un point de départ ou le long d’une ligne.",
          "L’intensité, avec largeur de cellule et taux de dommage en dessous.",
          "Cherche la trajectoire la plus coûteuse pour votre portefeuille.",
          "Le déroulement de l’orage ; les traits rouges indiquent quand des sites sont touchés.",
          "Sites atteints, leur exposition et la perte brute. En dessous : les affaires nouvelles atteintes mais non comptées.",
          "La trajectoire sur la carte, avec la cellule d’orage à son extrémité.",
        ],
      },
    },
    body: {
      en: [
        "Searches for the straight track that costs the portfolio most at the strength, speed and duration you set. It tries tracks through each of the 60 sites with the largest exposure in twelve directions, and tracks through pairs of them.",
        "It is a search, not a proven maximum and not a PML: curved tracks, other directions and tracks that pass between other sites are not examined. The event card says how many tracks were compared.",
      ],
      de: [
        "Sucht die gerade Zugbahn, die das Portfolio bei der eingestellten Stärke, Geschwindigkeit und Dauer am meisten kostet. Geprüft werden Zugbahnen durch jeden der 60 Standorte mit dem größten Exposure in zwölf Richtungen sowie Zugbahnen durch Paare von ihnen.",
        "Es ist eine Suche, kein bewiesenes Maximum und kein PML: Gekrümmte Zugbahnen, andere Richtungen und Bahnen zwischen anderen Standorten werden nicht untersucht. Die Ereigniskarte nennt, wie viele Zugbahnen verglichen wurden.",
      ],
      fr: [
        "Cherche la trajectoire droite qui coûte le plus au portefeuille pour l’intensité, la vitesse et la durée réglées. Sont essayées des trajectoires passant par chacun des 60 sites à la plus forte exposition dans douze directions, ainsi que par des paires d’entre eux.",
        "C’est une recherche, pas un maximum démontré ni un PML : les trajectoires courbes, les autres directions et les trajectoires passant entre d’autres sites ne sont pas examinées. La fiche d’événement indique combien de trajectoires ont été comparées.",
      ],
    },
  },
  {
    id: "real-events",
    title: { en: "Real storms", de: "Echte Unwetter", fr: "Orages réels" },
    body: {
      en: [
        "Three sources bring real storms onto the map: the radar hail cells the app collects from the Deutscher Wetterdienst while it runs, historic storm days from the weather service’s radar climatology since 2001 (heavy precipitation as a stand-in for hail, one day is a download of 10 to 35 MB), and your own footprints imported as GeoJSON.",
        "For an imported file the source and its licence are your responsibility; the app marks it as not checked.",
      ],
      de: [
        "Drei Quellen bringen echte Unwetter auf die Karte: die Radar-Hagelzellen, die die App im laufenden Betrieb vom Deutschen Wetterdienst sammelt, historische Unwettertage aus der Radarklimatologie des Wetterdienstes seit 2001 (Starkniederschlag als Ersatzgröße für Hagel, ein Tag ist ein Download von 10 bis 35 MB) und eigene Flächen, die du als GeoJSON importierst.",
        "Bei einer importierten Datei liegen Quelle und Lizenz in deiner Verantwortung; die App kennzeichnet sie als nicht geprüft.",
      ],
      fr: [
        "Trois sources amènent des orages réels sur la carte : les cellules de grêle radar que l’application collecte auprès du Deutscher Wetterdienst pendant qu’elle fonctionne, des journées d’orages historiques issues de la climatologie radar du service météorologique depuis 2001 (fortes précipitations comme indicateur de grêle, une journée représente un téléchargement de 10 à 35 Mo), et vos propres emprises importées en GeoJSON.",
        "Pour un fichier importé, la source et sa licence relèvent de votre responsabilité ; l’application l’indique comme non vérifié.",
      ],
    },
  },
  {
    id: "limitations",
    title: { en: "Limitations", de: "Grenzen", fr: "Limites" },
    body: {
      en: [
        "A scenario is a stress test. It is not part of the hail EAL, changes no score and says nothing about how likely such a day is. The generated storms use typical sizes and speeds that were not fitted to observations.",
        "Loss scenario, capacity and notices are screening figures on exposure, not a loss estimate from a catastrophe model and not an engineering, legal or insurance decision.",
      ],
      de: [
        "Ein Szenario ist ein Stresstest. Es ist nicht Teil der Hagel-EAL, ändert keinen Score und sagt nichts darüber, wie wahrscheinlich ein solcher Tag ist. Die erzeugten Unwetter nutzen typische Größen und Geschwindigkeiten, die nicht an Beobachtungen angepasst wurden.",
        "Schadenszenario, Kapazität und Hinweise sind Screening-Zahlen zum Exposure, keine Schadenschätzung aus einem Katastrophenmodell und keine technische, rechtliche oder versicherungstechnische Entscheidung.",
      ],
      fr: [
        "Un scénario est un test de résistance. Il ne fait pas partie de l’EAL grêle, ne change aucun score et ne dit rien de la probabilité d’une telle journée. Les orages générés utilisent des tailles et des vitesses typiques, non ajustées sur des observations.",
        "Scénario de sinistre, capacité et notes sont des chiffres de screening sur l’exposition, pas une estimation de sinistre issue d’un modèle catastrophe ni une décision technique, juridique ou d’assurance.",
      ],
    },
    more: {
      page: "hail-model",
      label: { en: "Hail risk scoring", de: "Hagelrisiko-Bewertung", fr: "Évaluation du risque de grêle" },
    },
  },
];

export const HAIL_SCENARIOS_PAGE: Localized<React.ReactNode> = {
  en: <Sections sections={SCENARIOS} lang="en" />,
  de: <Sections sections={SCENARIOS} lang="de" />,
  fr: <Sections sections={SCENARIOS} lang="fr" />,
};
