import { type Section, Sections } from "@/components/docs-guide";
import type { Lang, Localized } from "@/lib/i18n";

/**
 * Working with a portfolio: lot boundaries, the review workflow, and reports
 * and exports. Facts follow docs/boundary-model.md, docs/boundary-editing.md
 * and docs/risk-model.md; UI labels are quoted as the app shows them in each
 * language, so check the locale files when a label changes.
 */

const BOUNDARIES: Section[] = [
  {
    id: "what-it-is",
    title: {
      en: "What the boundary is",
      de: "Was die Grenze ist",
      fr: "Ce qu’est la limite",
    },
    figure: {
      shot: "lot-outline-vehicles",
      caption: { en: "A lot with its boundary and the counted vehicles. Aerial image: © LGL-BW (2026), dl-de/by-2-0.", de: "Ein Gelände mit Grenze und gezählten Fahrzeugen. Luftbild: © LGL-BW (2026), dl-de/by-2-0.", fr: "Un terrain avec sa limite et les véhicules comptés. Image aérienne : © LGL-BW (2026), dl-de/by-2-0." },
      legend: { en: ["The boundary. Only vehicles inside it count. Here it also covers a road bridge, so a check is worthwhile.", "Each blue box is a counted vehicle.", "The pin of the site with its hail zone.", "The source of the map image."], de: ["Die Grenze. Nur Fahrzeuge darin zählen. Hier umfasst sie auch eine Straßenbrücke, eine Prüfung lohnt sich also.", "Jeder blaue Rahmen ist ein gezähltes Fahrzeug.", "Der Marker des Standorts mit seiner Hagelzone.", "Die Quelle des Kartenbilds."], fr: ["La limite. Seuls les véhicules à l’intérieur comptent. Ici, elle couvre aussi un pont routier : une vérification est utile.", "Chaque cadre bleu est un véhicule compté.", "Le repère du site avec sa zone de grêle.", "La source de l’image de la carte."] },
    },
    body: {
      en: [
        "The boundary decides which vehicles count: only vehicles inside it enter the count and the hail EAL. It is meant to cover the working lot of the dealership: forecourt, customer and staff parking, workshop yard and the buildings between them.",
        "The outline consists of cadastral lines. The app joins whole parcels from the open cadastre of the federal state. It is a screening aid, not a survey and not a statement about ownership.",
      ],
      de: [
        "Die Grenze bestimmt, welche Fahrzeuge zählen: Nur Fahrzeuge innerhalb gehen in die Zählung und die Hagel-EAL ein. Sie soll das Betriebsgelände des Autohauses abdecken: Vorplatz, Kunden- und Mitarbeiterparkplätze, Werkstatthof und die Gebäude dazwischen.",
        "Die Grenze besteht aus Katasterlinien. Die App fügt ganze Flurstücke aus dem offenen Kataster des Bundeslandes zusammen. Sie ist eine Screening-Hilfe, keine Vermessung und keine Aussage über Eigentum.",
      ],
      fr: [
        "La limite détermine quels véhicules comptent : seuls les véhicules à l’intérieur entrent dans le comptage et dans l’EAL grêle. Elle doit couvrir le terrain d’exploitation de la concession : parvis, parkings clients et personnel, cour d’atelier et les bâtiments entre eux.",
        "Le contour est fait de lignes cadastrales. L’application assemble des parcelles entières du cadastre ouvert du Land. C’est une aide au screening, pas un levé ni une indication de propriété.",
      ],
    },
  },
  {
    id: "how-it-is-found",
    title: {
      en: "How the app finds it",
      de: "Wie die App sie findet",
      fr: "Comment l’application la trouve",
    },
    body: {
      en: [
        "The app starts at the address point. Where the cadastre publishes addresses and the point lies on a road or on a neighboring plot, it moves to the parcel with the dealership’s address. A road parcel is never the start.",
        "From there the site grows one neighboring parcel at a time. A model weighs what speaks for one site: the shared border and what stands on it (hedge, wall, open ground), a building across both parcels, vehicles and their rows on the aerial image, the house number and the land use. Roads never join; housing, farmland and woodland weigh against joining.",
        "If no parcel or no vehicles are found, the app falls back, in this order, to the outline of the detected vehicles, a dealer area from OpenStreetMap, the parcel at the point or an estimated circle. Every fallback is marked for review.",
        "If the site’s image series was scanned, a new analysis also uses the archived images: a parcel that was hardly ever in use leaves, and a neighboring parcel that was in use on most images joins.",
      ],
      de: [
        "Die App beginnt am Adresspunkt. Wo das Kataster Adressen veröffentlicht und der Punkt auf einer Straße oder einem Nachbargrundstück liegt, wechselt sie auf das Flurstück mit der Adresse des Autohauses. Ein Straßenflurstück ist nie der Anfang.",
        "Von dort wächst der Standort Flurstück für Flurstück. Ein Modell wägt ab, was für ein gemeinsames Gelände spricht: die gemeinsame Grenze und was darauf steht (Hecke, Mauer, offene Fläche), ein Gebäude über beide Flurstücke, Fahrzeuge und ihre Reihen im Luftbild, die Hausnummer und die Nutzungsart. Straßen kommen nie dazu; Wohnbebauung, Acker und Wald sprechen dagegen.",
        "Findet die App kein Flurstück oder keine Fahrzeuge, weicht sie in dieser Reihenfolge aus: auf den Umriss der erkannten Fahrzeuge, eine Händlerfläche aus OpenStreetMap, das Flurstück am Punkt oder einen geschätzten Kreis. Jede Ausweichlösung wird zur Prüfung markiert.",
        "Ist die Bildreihe des Standorts gescannt, nutzt eine neue Analyse auch die archivierten Bilder: Ein Flurstück, das fast nie genutzt war, fällt heraus, und ein Nachbarflurstück, das auf den meisten Bildern genutzt war, kommt dazu.",
      ],
      fr: [
        "L’application part du point d’adresse. Là où le cadastre publie les adresses et que le point se trouve sur une route ou sur un terrain voisin, elle passe à la parcelle portant l’adresse de la concession. Une parcelle de voirie n’est jamais le point de départ.",
        "De là, le site s’étend parcelle voisine après parcelle voisine. Un modèle pèse ce qui plaide pour un même site : la limite commune et ce qui s’y trouve (haie, mur, terrain ouvert), un bâtiment à cheval sur les deux parcelles, les véhicules et leurs rangées sur l’image aérienne, le numéro de rue et l’usage du sol. Les routes ne sont jamais ajoutées ; l’habitat, les champs et la forêt plaident contre.",
        "Sans parcelle ou sans véhicules, l’application se rabat, dans cet ordre, sur le contour des véhicules détectés, une zone de concession d’OpenStreetMap, la parcelle au point ou un cercle estimé. Chaque solution de repli est marquée à vérifier.",
        "Si la série d’images du site a été analysée, une nouvelle analyse utilise aussi les images archivées : une parcelle presque jamais utilisée sort, et une parcelle voisine utilisée sur la plupart des images entre.",
      ],
    },
    more: {
      page: "stock-over-time",
      label: { en: "Stock over time", de: "Bestand über die Zeit", fr: "Stock dans le temps" },
    },
  },
  {
    id: "coverage",
    title: { en: "Where it works", de: "Wo es funktioniert", fr: "Où cela fonctionne" },
    body: {
      en: [
        "All 16 German states publish parcels the app can read. What comes with them differs: addresses in twelve states, land use in eleven. Bavaria has no open parcel data as shapes; the app traces the parcels from the official parcel map, accurate to about half a meter and without addresses. In Berlin, Bremen and Saarland only the shapes are available.",
        "Outside Germany the app has no parcels: the result is the vehicle outline, an OpenStreetMap dealer area or the circle, and it goes to review.",
        "When a state’s cadastre service does not answer, the analysis says that the cadastre was unreachable and asks to reanalyze later, instead of reporting that there are no parcels. Near a state border the app asks the neighboring states at the same time and takes the one that holds the point.",
      ],
      de: [
        "Alle 16 Bundesländer veröffentlichen Flurstücke, die die App lesen kann. Was dazukommt, ist verschieden: Adressen in zwölf Ländern, die Nutzungsart in elf. Bayern hat keine offenen Flurstücke als Geometrie; die App zeichnet sie aus der amtlichen Flurkarte nach, auf etwa einen halben Meter genau und ohne Adressen. In Berlin, Bremen und im Saarland gibt es nur die Geometrie.",
        "Außerhalb Deutschlands hat die App keine Flurstücke: Das Ergebnis ist der Fahrzeug-Umriss, eine OpenStreetMap-Händlerfläche oder der Kreis, und es geht in die Prüfung.",
        "Antwortet der Katasterdienst eines Landes nicht, meldet die Analyse, dass das Kataster nicht erreichbar war, und bittet um eine spätere Neuanalyse, statt „keine Flurstücke“ zu melden. Nahe einer Landesgrenze fragt die App die Nachbarländer gleichzeitig und nimmt das Land, in dem der Punkt liegt.",
      ],
      fr: [
        "Les 16 Länder allemands publient des parcelles que l’application peut lire. Ce qui les accompagne varie : adresses dans douze Länder, usage du sol dans onze. La Bavière n’a pas de parcelles ouvertes sous forme de géométries ; l’application les retrace d’après le plan parcellaire officiel, à environ un demi-mètre près et sans adresses. À Berlin, à Brême et en Sarre, seules les géométries sont disponibles.",
        "Hors d’Allemagne, l’application n’a pas de parcelles : le résultat est le contour des véhicules, une zone de concession d’OpenStreetMap ou le cercle, et il part en vérification.",
        "Lorsque le service cadastral d’un Land ne répond pas, l’analyse indique que le cadastre était injoignable et demande de relancer plus tard, au lieu d’annoncer qu’il n’y a pas de parcelles. Près d’une frontière entre Länder, l’application interroge les Länder voisins en même temps et retient celui qui contient le point.",
      ],
    },
  },
  {
    id: "confidence",
    title: {
      en: "Confidence and “Check boundary”",
      de: "Sicherheit und „Grenze prüfen“",
      fr: "Confiance et « Vérifier la limite »",
    },
    figure: {
      shot: "boundary-confidence",
      caption: { en: "The boundary in the site detail, with the reason for the check and the other suggestions. Aerial image: © LGL-BW (2026), dl-de/by-2-0.", de: "Die Grenze im Standortdetail, mit dem Grund für die Prüfung und den anderen Vorschlägen. Luftbild: © LGL-BW (2026), dl-de/by-2-0.", fr: "La limite dans le détail du site, avec le motif de la vérification et les autres propositions. Image aérienne : © LGL-BW (2026), dl-de/by-2-0." },
      legend: { en: ["The heading; below it the reason why this boundary is marked.", "The current boundary on the aerial image, with the counted vehicles.", "Area and confidence. The ⓘ explains the value.", "Opens the outline on the map for editing.", "What the app would suggest instead, with area and confidence.", "Takes the suggestion over and recounts at once."], de: ["Die Überschrift; darunter der Grund, warum diese Grenze markiert ist.", "Die aktuelle Grenze auf dem Luftbild mit den gezählten Fahrzeugen.", "Fläche und Sicherheit. Das ⓘ erklärt den Wert.", "Öffnet die Grenze auf der Karte zum Bearbeiten.", "Was die App stattdessen vorschlägt, mit Fläche und Sicherheit.", "Übernimmt den Vorschlag und zählt sofort neu."], fr: ["Le titre ; en dessous, le motif pour lequel cette limite est marquée.", "La limite actuelle sur l’image aérienne, avec les véhicules comptés.", "Surface et confiance. Le ⓘ explique la valeur.", "Ouvre le contour sur la carte pour le modifier.", "Ce que l’application propose à la place, avec surface et confiance.", "Reprend la proposition et recompte aussitôt."] },
    },
    body: {
      en: [
        "Each boundary carries a confidence, for example 75 %. It is a fixed value per method to compare proposals, not a probability: 75 % does not mean that three of four outlines are right.",
        "A site assembled from parcels without doubt gets 75 %, with a doubtful neighboring parcel 60 %. The fallbacks get less, the circle 10 %. A boundary you edited on the map counts as 100 %. A suggestion you took over with “Use this” keeps its own value but counts as confirmed.",
        "Below the review threshold (70 % by default) a boundary is marked “Check boundary”. Some reasons mark it at any confidence. The app names the reason:",
      ],
      de: [
        "Jede Grenze trägt eine Sicherheit, etwa 75 %. Das ist ein fester Wert je Verfahren, um Vorschläge zu vergleichen, keine Wahrscheinlichkeit: 75 % heißt nicht, dass drei von vier Grenzen stimmen.",
        "Ein Standort aus Flurstücken ohne Zweifel bekommt 75 %, mit einem unsicheren Nachbarflurstück 60 %. Die Ausweichlösungen bekommen weniger, der Kreis 10 %. Eine Grenze, die du auf der Karte bearbeitet hast, zählt als 100 %. Ein Vorschlag, den du mit „Übernehmen“ gewählt hast, behält seinen Wert, gilt aber als bestätigt.",
        "Unter der Prüfschwelle (ab Werk 70 %) wird eine Grenze mit „Grenze prüfen“ markiert. Manche Gründe markieren sie bei jeder Sicherheit. Die App nennt den Grund:",
      ],
      fr: [
        "Chaque limite porte une confiance, par exemple 75 %. C’est une valeur fixe par méthode pour comparer les propositions, pas une probabilité : 75 % ne signifie pas que trois contours sur quatre sont justes.",
        "Un site assemblé à partir de parcelles sans doute obtient 75 %, avec une parcelle voisine incertaine 60 %. Les solutions de repli obtiennent moins, le cercle 10 %. Une limite modifiée sur la carte compte pour 100 %. Une proposition reprise avec « Utiliser » garde sa valeur mais compte comme confirmée.",
        "Sous le seuil de vérification (70 % par défaut), une limite est marquée « Vérifier la limite ». Certains motifs la marquent quelle que soit la confiance. L’application en donne le motif :",
      ],
    },
    table: {
      head: { en: ["Reason in the app", "What it means", "What to do"], de: ["Grund in der App", "Was er bedeutet", "Was tun"], fr: ["Motif dans l’application", "Ce qu’il signifie", "Que faire"] },
      rows: { en: [["low confidence in the source", "The value is below the threshold.", "Compare the outline with the image. Confirm it, or take another suggestion."], ["no source at the point, only an estimated boundary (circle)", "Neither parcels nor another source were found.", "Draw the outline yourself. The count inside a circle says little."], ["the point lies outside the boundary", "Address and lot do not match exactly.", "Check that the lot belongs to this dealer."], ["the point lies beside the dealership lot", "The vehicles stand on the neighboring plot.", "Add or change the parcel."], ["a row of vehicles stands just outside", "At least ten vehicles, and a quarter or more of the stock, stand just outside.", "If they belong to the dealer, add their parcel."], ["no dealership vehicles at the point", "No lot was recognized at the address.", "Check the position of the site first."], ["the point lies in woodland or open land", "The address was placed wrongly.", "The position cannot be moved: add the site again with the right address and delete the old one."], ["cadastre incomplete, the parcel at the point is missing", "The cadastral service did not deliver every parcel.", "Reanalyze later or draw the outline."], ["the site reaches beyond the aerial image", "Part of the lot may be missing.", "Check the neighboring parcels and add them."], ["winter image: vehicles in shadow may be missing", "Low sun and long shadows. The count may be too low.", "Check the count on the map."], ["the aerial image is several years old", "The site may have changed.", "Compare the [image series](stock-over-time) or ask the dealer."], ["detected by an older version", "The outline comes from an earlier version of the detection.", "Reanalyze."]], de: [["geringe Sicherheit der Quelle", "Der Wert liegt unter der Prüfschwelle.", "Grenze mit dem Bild vergleichen. Bestätigen oder einen anderen Vorschlag übernehmen."], ["keine Quelle am Punkt, nur eine geschätzte Grenze (Kreis)", "Weder Flurstücke noch eine andere Quelle wurden gefunden.", "Die Grenze selbst zeichnen. Die Zählung in einem Kreis sagt wenig."], ["der Punkt liegt außerhalb der Grenze", "Adresse und Gelände passen nicht genau zusammen.", "Prüfen, ob das Gelände zu diesem Händler gehört."], ["der Punkt liegt neben dem Gelände mit den Fahrzeugen", "Die Fahrzeuge stehen auf dem Nachbargrundstück.", "Flurstück hinzufügen oder wechseln."], ["eine Fahrzeugreihe steht knapp außerhalb", "Mindestens zehn Fahrzeuge und mindestens ein Viertel des Bestands stehen knapp außerhalb.", "Gehören sie dem Händler, ihr Flurstück hinzufügen."], ["am Punkt stehen keine Fahrzeuge eines Betriebs", "An der Adresse wurde kein Gelände erkannt.", "Zuerst die Lage des Standorts prüfen."], ["der Punkt liegt im Wald oder auf freiem Feld", "Die Adresse wurde falsch verortet.", "Die Position lässt sich nicht verschieben: den Standort mit der richtigen Adresse neu anlegen und den alten löschen."], ["Kataster unvollständig, das Flurstück am Punkt fehlt", "Der Katasterdienst hat nicht alle Flurstücke geliefert.", "Später neu analysieren oder die Grenze zeichnen."], ["der Standort reicht über das Luftbild hinaus", "Ein Teil des Geländes kann fehlen.", "Angrenzende Flurstücke prüfen und hinzufügen."], ["Winterbild: Fahrzeuge im Schatten können fehlen", "Tiefe Sonne und lange Schatten. Die Zählung kann zu niedrig sein.", "Die Zählung auf der Karte prüfen."], ["Luftbild ist mehrere Jahre alt", "Das Gelände kann sich verändert haben.", "Die [Bildreihe](stock-over-time) vergleichen oder den Händler fragen."], ["mit einer älteren Version erkannt", "Die Grenze stammt aus einer früheren Version der Erkennung.", "Neu analysieren."]], fr: [["faible confiance dans la source", "La valeur est sous le seuil.", "Comparez le contour avec l’image. Confirmez-le ou prenez une autre proposition."], ["aucune source au point, seulement une limite estimée (cercle)", "Ni parcelles ni autre source n’ont été trouvées.", "Dessinez le contour vous-même. Un comptage dans un cercle dit peu."], ["le point se trouve hors de la limite", "L’adresse et le terrain ne coïncident pas exactement.", "Vérifiez que le terrain appartient à ce concessionnaire."], ["le point se trouve à côté du parc de véhicules", "Les véhicules sont sur le terrain voisin.", "Ajoutez ou changez la parcelle."], ["une rangée de véhicules se trouve juste à l’extérieur", "Au moins dix véhicules, et au moins un quart du stock, sont juste à l’extérieur.", "S’ils appartiennent au concessionnaire, ajoutez leur parcelle."], ["aucun véhicule de concession au point", "Aucun terrain n’a été reconnu à l’adresse.", "Vérifiez d’abord l’emplacement du site."], ["le point se trouve en forêt ou en terrain ouvert", "L’adresse a été mal placée.", "La position ne se déplace pas : ajoutez à nouveau le site avec la bonne adresse et supprimez l’ancien."], ["cadastre incomplet, la parcelle au point manque", "Le service cadastral n’a pas livré toutes les parcelles.", "Réanalysez plus tard ou dessinez le contour."], ["le site dépasse l’image aérienne", "Une partie du terrain peut manquer.", "Vérifiez les parcelles voisines et ajoutez-les."], ["image d’hiver : des véhicules à l’ombre peuvent manquer", "Soleil bas et longues ombres. Le nombre peut être trop bas.", "Vérifiez le comptage sur la carte."], ["l’image aérienne date de plusieurs années", "Le site a pu changer.", "Comparez la [série d’images](stock-over-time) ou interrogez le concessionnaire."], ["détectée par une version antérieure", "Le contour vient d’une version antérieure de la détection.", "Réanalysez."]] },
    },
  },
  {
    id: "confirm-or-correct",
    title: {
      en: "Confirm, switch or correct",
      de: "Bestätigen, wechseln oder korrigieren",
      fr: "Confirmer, changer ou corriger",
    },
    body: {
      en: [
        "“Confirm boundary” keeps the outline and replaces the mark with “Confirmed”. The percentage stays: it describes the source, not your check. A confirmed boundary survives every later analysis. It was checked on the image, not surveyed.",
        "The app keeps its other proposals, such as “Sure parcels only”, “With doubtful neighboring parcels” or “Vehicle outline”. “Use this” replaces the boundary; the vehicles are recounted inside it, and you can undo the change.",
        "“Edit on map” opens three tools that can be mixed:",
      ],
      de: [
        "„Grenze bestätigen“ behält die Grenze und ersetzt die Markierung durch „Bestätigt“. Die Prozentzahl bleibt: Sie beschreibt die Quelle, nicht deine Prüfung. Eine bestätigte Grenze übersteht jede spätere Analyse. Bestätigt heißt: am Bild geprüft, nicht vermessen.",
        "Die App behält ihre anderen Vorschläge, etwa „Nur sichere Flurstücke“, „Mit unsicheren Nachbarflurstücken“ oder „Fahrzeug-Umriss“. „Übernehmen“ ersetzt die Grenze; die Fahrzeuge werden darin neu gezählt, und du kannst die Änderung rückgängig machen.",
        "„Auf Karte bearbeiten“ öffnet drei Werkzeuge, die sich mischen lassen:",
      ],
      fr: [
        "« Confirmer la limite » conserve le contour et remplace la marque par « Confirmée ». Le pourcentage reste : il décrit la source, pas votre vérification. Une limite confirmée est gardée lors de chaque analyse ultérieure. Confirmée signifie vérifiée sur l’image, pas mesurée par un géomètre.",
        "L’application garde ses autres propositions, comme « Parcelles sûres uniquement », « Avec les parcelles voisines incertaines » ou « Contour des véhicules ». « Utiliser » remplace la limite ; les véhicules y sont recomptés, et vous pouvez annuler.",
        "« Modifier sur la carte » ouvre trois outils que l’on peut combiner :",
      ],
    },
    list: {
      en: [
        "“Points”: drag the corner points of the outline or add new ones.",
        "“Parcels”: a tap adds a whole parcel or takes it out. The parcel under the pointer shows green or red for what the tap would do.",
        "“Address”: enter another address of the site, for example a second building across the road. Its parcels are added, and later automatic runs use the address too.",
      ],
      de: [
        "„Punkte“: Eckpunkte der Grenze ziehen oder neue einfügen.",
        "„Flurstücke“: Ein Tipp fügt ein ganzes Flurstück hinzu oder nimmt es heraus. Das Flurstück unter dem Zeiger zeigt grün oder rot, was der Tipp bewirken würde.",
        "„Adresse“: eine weitere Adresse des Standorts eingeben, etwa ein zweites Gebäude auf der anderen Straßenseite. Ihre Flurstücke kommen dazu, und spätere automatische Läufe nutzen die Adresse ebenfalls.",
      ],
      fr: [
        "« Points » : faites glisser les sommets du contour ou ajoutez-en.",
        "« Parcelles » : un clic ajoute une parcelle entière ou la retire. La parcelle sous le pointeur s’affiche en vert ou en rouge selon l’effet du clic.",
        "« Adresse » : saisissez une autre adresse du site, par exemple un second bâtiment de l’autre côté de la rue. Ses parcelles sont ajoutées, et les analyses automatiques ultérieures utilisent aussi l’adresse.",
      ],
    },
    after: {
      en: [
        "“Save & recount vehicles” stores the edit and counts the vehicles inside the new outline. An outline made by hand survives a re-analysis.",
        "When a boundary was computed by an older version of the boundary detection, the site detail says so and offers “Recompute”. A drawn or confirmed boundary is never called outdated.",
      ],
      de: [
        "„Speichern & Fahrzeuge neu zählen“ speichert die Änderung und zählt die Fahrzeuge in der neuen Grenze. Eine von Hand erstellte Grenze übersteht eine Neuanalyse.",
        "Wurde eine Grenze mit einer älteren Version der Grenzerkennung berechnet, sagt das Standortdetail das und bietet „Neu berechnen“ an. Eine gezeichnete oder bestätigte Grenze gilt nie als veraltet.",
      ],
      fr: [
        "« Enregistrer et recompter » enregistre la modification et compte les véhicules dans le nouveau contour. Un contour fait à la main est conservé lors d’une nouvelle analyse.",
        "Si une limite a été calculée avec une version antérieure de la détection des limites, le détail du site l’indique et propose « Recalculer ». Une limite dessinée ou confirmée n’est jamais considérée comme périmée.",
      ],
    },
  },
  {
    id: "editor-buttons",
    title: { en: "What the editor buttons save", de: "Was die Knöpfe im Editor speichern", fr: "Ce que les boutons de l’éditeur enregistrent" },
    figure: {
      shot: "boundary-editor",
      caption: {
        en: "Editing a boundary on the map. One corner was dragged out, so the second card appeared. Aerial image: © LGL-BW (2026), dl-de/by-2-0.",
        de: "Eine Grenze auf der Karte bearbeiten. Eine Ecke wurde nach außen gezogen, deshalb erschien die zweite Karte. Luftbild: © LGL-BW (2026), dl-de/by-2-0.",
        fr: "Modifier une limite sur la carte. Un sommet a été tiré vers l’extérieur, d’où le second panneau. Image aérienne : © LGL-BW (2026), dl-de/by-2-0.",
      },
      legend: {
        en: [
          "The three tools: “Points”, “Parcels” and “Address”.",
          "A corner point. Drag it to move the outline.",
          "“Save & recount vehicles” stores the outline and counts again.",
          "“Undo” takes back the last step.",
          "“Revert to default” goes back to the outline the app found.",
          "“Done” ends editing without saving.",
        ],
        de: [
          "Die drei Werkzeuge: „Punkte“, „Flurstücke“ und „Adresse“.",
          "Ein Eckpunkt. Zieh ihn, um die Grenze zu verschieben.",
          "„Speichern & Fahrzeuge neu zählen“ speichert die Grenze und zählt neu.",
          "„Rückgängig“ nimmt den letzten Schritt zurück.",
          "„Standard wiederherstellen“ geht zurück zur Grenze, die die App gefunden hat.",
          "„Fertig“ beendet das Bearbeiten, ohne zu speichern.",
        ],
        fr: [
          "Les trois outils : « Points », « Parcelles » et « Adresse ».",
          "Un sommet. Faites-le glisser pour déplacer le contour.",
          "« Enregistrer et recompter » enregistre le contour et recompte.",
          "« Annuler » annule la dernière étape.",
          "« Rétablir par défaut » revient au contour trouvé par l’application.",
          "« Terminé » met fin à la modification sans enregistrer.",
        ],
      },
    },
    body: { en: ["While you edit, every step shows its effect at once. It stays an open edit until you save."], de: ["Beim Bearbeiten wirkt jeder Schritt sofort sichtbar. Er bleibt eine offene Änderung, bis du speicherst."], fr: ["Pendant la modification, chaque étape montre aussitôt son effet. Elle reste ouverte jusqu’à l’enregistrement."] },
    table: {
      head: { en: ["Button", "Saved?", "What it does"], de: ["Knopf", "Gespeichert?", "Was er tut"], fr: ["Bouton", "Enregistré ?", "Ce qu’il fait"] },
      rows: { en: [["Save & recount vehicles", "Yes", "Stores the outline and counts the vehicles inside it."], ["Undo (Ctrl+Z, ⌘Z)", "No", "Takes back the last step. Back at the starting outline, the edit closes."], ["Revert to default", "No, save afterwards", "Goes back to the outline the app found."], ["Done", "No", "Only ends editing. The app keeps reminding you of the unsaved boundary."], ["Use this (in the site detail)", "Yes", "Replaces the outline with the suggestion and recounts. The message offers to undo it."], ["Confirm boundary", "Yes", "Keeps the outline and clears the mark. No recount."]], de: [["Speichern & Fahrzeuge neu zählen", "Ja", "Speichert die Grenze und zählt die Fahrzeuge darin."], ["Rückgängig (Strg+Z, ⌘Z)", "Nein", "Nimmt den letzten Schritt zurück. Wieder bei der Ausgangsgrenze, schließt sich die Änderung."], ["Standard wiederherstellen", "Nein, danach speichern", "Geht zurück zur Grenze, die die App gefunden hat."], ["Fertig", "Nein", "Beendet nur das Bearbeiten. Die App erinnert weiter an die ungespeicherte Grenze."], ["Übernehmen (im Standortdetail)", "Ja", "Ersetzt die Grenze durch den Vorschlag und zählt neu. Die Meldung bietet an, das rückgängig zu machen."], ["Grenze bestätigen", "Ja", "Behält die Grenze und entfernt die Markierung. Keine neue Zählung."]], fr: [["Enregistrer et recompter", "Oui", "Enregistre le contour et compte les véhicules à l’intérieur."], ["Annuler (Ctrl+Z, ⌘Z)", "Non", "Annule la dernière étape. De retour au contour de départ, la modification se ferme."], ["Rétablir par défaut", "Non, enregistrez ensuite", "Revient au contour trouvé par l’application."], ["Terminé", "Non", "Met seulement fin à la modification. L’application continue de rappeler la limite non enregistrée."], ["Utiliser (dans le détail du site)", "Oui", "Remplace le contour par la proposition et recompte. Le message propose d’annuler."], ["Confirmer la limite", "Oui", "Garde le contour et retire la marque. Pas de nouveau comptage."]] },
    },
    after: { en: ["If you undo an edit that is already saved, the app opens a new edit; save it to recount. After an update of the app, the first recount can differ by a few vehicles from a count stored by an older version."], de: ["Machst du eine schon gespeicherte Änderung rückgängig, öffnet die App eine neue Änderung; speichere sie, damit neu gezählt wird. Nach einem Update der App kann die erste neue Zählung um einige Fahrzeuge von einer Zahl abweichen, die eine ältere Version gespeichert hat."], fr: ["Si vous annulez une modification déjà enregistrée, l’application en ouvre une nouvelle ; enregistrez-la pour recompter. Après une mise à jour, le premier nouveau comptage peut différer de quelques véhicules d’un nombre enregistré par une version antérieure."] },
  },
  {
    id: "sources-disagree",
    title: { en: "“Boundary sources do not sufficiently agree”", de: "„Grenzquellen stimmen nicht ausreichend überein“", fr: "« Les sources de limites ne concordent pas suffisamment »" },
    body: { en: ["This is a note, not an error. The app compared the outline with a second source, and the two overlap by less than 35 %. It appears only when there was a second source to compare with.", "Look at the outline on the image and at the other suggestions. If the outline fits the lot, confirm it; if not, take a suggestion or edit it."], de: ["Das ist ein Hinweis, kein Fehler. Die App hat die Grenze mit einer zweiten Quelle verglichen, und beide überschneiden sich zu weniger als 35 %. Er erscheint nur, wenn es eine zweite Quelle zum Vergleichen gab.", "Sieh dir die Grenze auf dem Bild und die anderen Vorschläge an. Passt sie zum Gelände, bestätige sie; sonst übernimm einen Vorschlag oder bearbeite sie."], fr: ["C’est une remarque, pas une erreur. L’application a comparé le contour à une seconde source, et les deux se recouvrent à moins de 35 %. Elle n’apparaît que s’il y avait une seconde source à comparer.", "Regardez le contour sur l’image et les autres propositions. S’il correspond au terrain, confirmez-le ; sinon, reprenez une proposition ou modifiez-le."] },
  },
  {
    id: "accuracy",
    title: { en: "How good it is", de: "Wie gut sie ist", fr: "Quelle qualité" },
    body: {
      en: [
        "On 45 dealerships drawn at random and outlined by hand without seeing the app’s result (December 2026), 36 boundaries were fine: at most a quarter of the lot missing and at most a quarter too much. Of the nine that were not, eight were marked for review. For 39 of the 45, the result or one of the offered alternatives was fine.",
        "With the image series scanned, 38 of the 45 were fine; two sites more are too few to state a rate.",
        "Roughly four in five boundaries fit, and nearly all of the others are marked. That is what the review is for.",
      ],
      de: [
        "An 45 zufällig gezogenen Autohäusern, deren Gelände von Hand eingezeichnet wurde, ohne das Ergebnis der App zu sehen (Dezember 2026), passten 36 Grenzen: höchstens ein Viertel des Geländes fehlte und höchstens ein Viertel war zu viel. Von den neun übrigen waren acht zur Prüfung markiert. Bei 39 der 45 passte das Ergebnis oder einer der angebotenen Vorschläge.",
        "Mit gescannter Bildreihe passten 38 der 45; zwei Standorte mehr sind zu wenige für eine Quote.",
        "Etwa vier von fünf Grenzen passen, und fast alle übrigen sind markiert. Dafür gibt es die Prüfung.",
      ],
      fr: [
        "Sur 45 concessions tirées au hasard et dont le terrain a été tracé à la main sans voir le résultat de l’application (décembre 2026), 36 limites convenaient : au plus un quart du terrain manquant et au plus un quart en trop. Sur les neuf autres, huit étaient marquées à vérifier. Pour 39 des 45, le résultat ou l’une des propositions offertes convenait.",
        "Avec la série d’images analysée, 38 des 45 convenaient ; deux sites de plus, c’est trop peu pour annoncer un taux.",
        "Environ quatre limites sur cinq conviennent, et presque toutes les autres sont marquées. C’est à cela que sert la vérification.",
      ],
    },
  },
  {
    id: "limitations",
    title: { en: "Limitations", de: "Grenzen des Verfahrens", fr: "Limites de la méthode" },
    body: {
      en: [
        "A second building of the same dealer under another house number is usually left out. A parcel larger than the lot, such as a retail park or a shared plot, cannot be divided, and a row of cars on the neighbor’s parcel stays outside, because the result consists of whole parcels. A wrong address point is not always corrected. Vehicles under trees, in shadow or indoors are not seen, and the aerial image can be older than the site as it is today.",
        "The boundary is a screening estimate, not an engineering, legal or underwriting determination of the extent of a site. The proof of a parcel remains the certified extract from the cadastre office.",
      ],
      de: [
        "Ein zweites Gebäude desselben Händlers unter einer anderen Hausnummer bleibt meist außen vor. Ein Flurstück, das größer ist als das Gelände, etwa ein Fachmarktzentrum oder ein geteiltes Grundstück, lässt sich nicht teilen, und eine Fahrzeugreihe auf dem Flurstück des Nachbarn bleibt draußen, weil das Ergebnis aus ganzen Flurstücken besteht. Ein falscher Adresspunkt wird nicht immer korrigiert. Fahrzeuge unter Bäumen, im Schatten oder in Hallen sieht die App nicht, und das Luftbild kann älter sein als das Gelände von heute.",
        "Die Grenze ist eine Screening-Schätzung, keine technische, rechtliche oder versicherungstechnische Feststellung der Ausdehnung eines Standorts. Der Nachweis eines Flurstücks bleibt der beglaubigte Auszug des Katasteramts.",
      ],
      fr: [
        "Un second bâtiment du même concessionnaire sous un autre numéro de rue est généralement laissé de côté. Une parcelle plus grande que le terrain, comme une zone commerciale ou un terrain partagé, ne peut pas être divisée, et une rangée de voitures sur la parcelle du voisin reste à l’extérieur, car le résultat est fait de parcelles entières. Un point d’adresse erroné n’est pas toujours corrigé. Les véhicules sous des arbres, à l’ombre ou à l’intérieur ne sont pas vus, et l’image aérienne peut être plus ancienne que le site actuel.",
        "La limite est une estimation de screening, pas une détermination technique, juridique ou de souscription de l’étendue d’un site. La preuve d’une parcelle reste l’extrait certifié du service du cadastre.",
      ],
    },
  },
];

const REVIEW: Section[] = [
  {
    id: "queue",
    title: { en: "The review queue", de: "Die Prüfliste", fr: "La file de vérification" },
    figure: {
      shot: "review-queue",
      caption: { en: "One step of the review. Name and contract data of the site are made up.", de: "Ein Schritt der Prüfung. Name und Vertragsdaten des Standorts sind erfunden.", fr: "Une étape de la revue. Le nom et les données de contrat du site sont inventés." },
      legend: { en: ["Your progress through the queue.", "A reason, with an explanation. A site can have several.", "What the app recommends for these reasons.", "Opens the outline on the map; the review waits.", "Clears all reasons of this site and shows the next one.", "Leaves the site in the queue."], de: ["Dein Fortschritt in der Liste.", "Ein Grund mit Erklärung. Ein Standort kann mehrere haben.", "Was die App bei diesen Gründen empfiehlt.", "Öffnet die Grenze auf der Karte; die Prüfung wartet.", "Erledigt alle Gründe dieses Standorts und zeigt den nächsten.", "Lässt den Standort in der Liste."], fr: ["Votre progression dans la file.", "Un motif, avec une explication. Un site peut en avoir plusieurs.", "Ce que l’application recommande pour ces motifs.", "Ouvre le contour sur la carte ; la revue attend.", "Règle tous les motifs de ce site et affiche le suivant.", "Laisse le site dans la file."] },
    },
    body: {
      en: [
        "After an analysis the app collects what a person should look at. The button “Review (n)” on the dashboard and the notice on the map open the same queue, with the highest hail EAL first. Filter and search do not apply to it.",
      ],
      de: [
        "Nach einer Analyse sammelt die App, was sich ein Mensch ansehen sollte. Die Schaltfläche „Prüfen (n)“ im Dashboard und der Hinweis auf der Karte öffnen dieselbe Liste, die höchste Hagel-EAL zuerst. Filter und Suche gelten dort nicht.",
      ],
      fr: [
        "Après une analyse, l’application rassemble ce qu’une personne devrait regarder. Le bouton « Vérifier (n) » du tableau de bord et l’avis sur la carte ouvrent la même file, l’EAL grêle la plus élevée en premier. Le filtre et la recherche ne s’y appliquent pas.",
      ],
    },
    more: {
      page: "boundaries",
      label: { en: "Lot boundaries", de: "Grundstücksgrenzen", fr: "Limites de terrain" },
    },
  },
  {
    id: "reasons",
    title: { en: "Every reason and what to do", de: "Alle Gründe und was zu tun ist", fr: "Tous les motifs et que faire" },
    body: { en: ["A reason changes no figure. It only says that a person should look. A deviating declared vehicle count or a possible under-insurance is no reason and creates no dashboard note: read them in the [site detail](site-detail#exposure-and-sum-insured)."], de: ["Ein Grund ändert keine Zahl. Er sagt nur, dass ein Mensch hinsehen sollte. Eine abweichende gemeldete Fahrzeugzahl oder eine mögliche Unterversicherung ist kein Grund und erzeugt keinen Hinweis im Dashboard: Lies sie im [Standortdetail](site-detail#exposure-and-sum-insured) nach."], fr: ["Un motif ne modifie aucun chiffre. Il dit seulement qu’une personne devrait regarder. Un nombre de véhicules déclaré différent ou une possible sous-assurance n’est pas un motif et ne crée aucun point dans le tableau de bord : consultez-les dans le [détail du site](site-detail#exposure-and-sum-insured)."] },
    table: {
      head: { en: ["Reason", "What it means", "What to do"], de: ["Grund", "Was er bedeutet", "Was tun"], fr: ["Motif", "Ce qu’il signifie", "Que faire"] },
      rows: { en: [["Check lot boundary", "The outline is uncertain, see [every boundary reason](boundaries#confidence).", "Compare it with the image, then confirm or correct it."], ["No aerial image: vehicles not counted", "The image could not be loaded. The site has no hail EAL.", "Reanalyze."], ["Aerial image outdated", "The counted image is two years old or more.", "Reanalyze if a newer image exists. Otherwise compare the image series or ask the dealer."], ["Underwriting notice", "A notice of the highest severity: hail zone 4 or higher, maximum indemnity reached, accumulation above the threshold or capacity used up.", "Read the notice in the site detail and decide."], ["Deviation from the hand count", "The detection is more than 20 % off your own count in the image series.", "Compare both. If your count is right, correct the vehicle count."], ["Boundary does not fit according to the image check", "An observation of the optional AI image check, with model and date.", "Look yourself. The AI can be wrong."], ["Aerial image unusable", "The AI image check found the image unsuitable for counting.", "Look at the image. If the check is right, enter the count yourself."]], de: [["Grundstücksgrenze prüfen", "Die Grenze ist unsicher, siehe [alle Gründe zur Grenze](boundaries#confidence).", "Mit dem Bild vergleichen, dann bestätigen oder korrigieren."], ["Kein Luftbild: Fahrzeuge nicht gezählt", "Das Bild ließ sich nicht laden. Der Standort hat keine Hagel-EAL.", "Neu analysieren."], ["Luftbild veraltet", "Das gezählte Bild ist zwei Jahre alt oder älter.", "Neu analysieren, wenn es ein neueres Bild gibt. Sonst die Bildreihe vergleichen oder den Händler fragen."], ["Underwriting-Hinweis", "Ein Hinweis der höchsten Stufe: Hagelzone 4 oder höher, Höchstentschädigung erreicht, Kumulation über der Schwelle oder Kapazität ausgeschöpft.", "Den Hinweis im Standortdetail lesen und entscheiden."], ["Abweichung zur Handzählung", "Die Erkennung weicht um mehr als 20 % von deiner Zählung in der Bildreihe ab.", "Beide vergleichen. Stimmt deine Zählung, die Fahrzeugzahl korrigieren."], ["Grenze passt laut Bildprüfung nicht", "Eine Beobachtung der optionalen KI-Bildprüfung, mit Modell und Datum.", "Selbst hinsehen. Die KI kann sich irren."], ["Luftbild unbrauchbar", "Die KI-Bildprüfung hält das Bild für ungeeignet zum Zählen.", "Das Bild ansehen. Stimmt es, die Fahrzeugzahl selbst eintragen."]], fr: [["Vérifier la limite du terrain", "Le contour est incertain, voir [tous les motifs de limite](boundaries#confidence).", "Comparez-le avec l’image, puis confirmez ou corrigez."], ["Pas d’image aérienne : véhicules non comptés", "L’image n’a pas pu être chargée. Le site n’a pas d’EAL grêle.", "Réanalysez."], ["Image aérienne ancienne", "L’image comptée a deux ans ou plus.", "Réanalysez s’il existe une image plus récente. Sinon, comparez la série d’images ou interrogez le concessionnaire."], ["Note de souscription", "Une note du niveau le plus élevé : zone de grêle 4 ou plus, indemnité maximale atteinte, cumul au-dessus du seuil ou capacité épuisée.", "Lisez la note dans le détail du site et décidez."], ["Écart avec le comptage à la main", "La détection s’écarte de plus de 20 % de votre comptage dans la série d’images.", "Comparez les deux. Si le vôtre est juste, corrigez le nombre de véhicules."], ["La limite ne correspond pas selon le contrôle de l’image", "Une observation du contrôle d’image IA facultatif, avec modèle et date.", "Regardez vous-même. L’IA peut se tromper."], ["Image aérienne inutilisable", "Le contrôle d’image IA juge l’image impropre au comptage.", "Regardez l’image. Si c’est exact, saisissez le nombre vous-même."]] },
    },
  },
  {
    id: "when-done",
    title: { en: "When is a site done?", de: "Wann ist ein Standort erledigt?", fr: "Quand un site est-il terminé ?" },
    body: { en: ["When you click “Confirm boundary · next” or “Reviewed · next”. One click clears all reasons of the site, so read them all first. “Skip” leaves the site open.", "Two things do not finish a site: a review status such as “Write”, and confirming the boundary outside the review if there are other reasons.", "A finished site comes back after a new analysis, a new boundary, a new count or a newer observation."], de: ["Mit „Grenze bestätigen · weiter“ oder „Geprüft · weiter“. Ein Klick erledigt alle Gründe des Standorts, lies sie also vorher alle. „Überspringen“ lässt den Standort offen.", "Zweierlei schließt einen Standort nicht ab: ein Prüfstatus wie „Zeichnen“ und das Bestätigen der Grenze außerhalb der Prüfung, wenn es weitere Gründe gibt.", "Ein erledigter Standort kehrt nach einer neuen Analyse, einer neuen Grenze, einer neuen Zählung oder einer neueren Beobachtung zurück."], fr: ["Quand vous cliquez sur « Confirmer la limite · suivant » ou « Vérifié · suivant ». Un clic règle tous les motifs du site ; lisez-les donc tous avant. « Passer » laisse le site ouvert.", "Deux choses ne terminent pas un site : un statut comme « Souscrire », et la confirmation de la limite hors de la revue s’il y a d’autres motifs.", "Un site terminé revient après une nouvelle analyse, une nouvelle limite, un nouveau comptage ou une observation plus récente."] },
  },
  {
    id: "check-on-map",
    title: { en: "“Check boundaries on the map”", de: "„Grenzen auf der Karte prüfen“", fr: "« Vérifier les limites sur la carte »" },
    body: { en: ["This button in the map notice is a shorter pass, for boundaries only. It goes through the marked boundaries of the sites your filter shows: `Enter` confirms and moves on, `E` corrects, `N` goes on without confirming. Confirming here clears the boundary reason; other reasons keep the site in the queue.", "The numbers therefore differ. “n review items, m of them boundaries” in the notice counts sites of the whole portfolio, like “Review (n)”. “1/m” during the pass counts only boundaries within the filter."], de: ["Dieser Knopf im Hinweis auf der Karte startet einen kürzeren Durchlauf nur für Grenzen. Er geht die markierten Grenzen der Standorte durch, die dein Filter zeigt: `Enter` bestätigt und geht weiter, `E` korrigiert, `N` geht ohne Bestätigung weiter. Das Bestätigen erledigt hier nur den Grund „Grenze“; mit weiteren Gründen bleibt der Standort in der Prüfliste.", "Die Zahlen unterscheiden sich deshalb. „n Prüfpunkte, davon m Grenzen“ im Hinweis zählt Standorte im ganzen Portfolio, wie „Prüfen (n)“. „1/m“ im Durchlauf zählt nur Grenzen innerhalb des Filters."], fr: ["Ce bouton de l’avis sur la carte lance un parcours plus court, réservé aux limites. Il passe en revue les limites marquées des sites affichés par votre filtre : `Entrée` confirme et avance, `E` corrige, `N` avance sans confirmer. Confirmer ici ne règle que le motif « limite » ; s’il y en a d’autres, le site reste dans la file.", "Les nombres diffèrent donc. « n points à vérifier, dont m limites » dans l’avis compte les sites de tout le portefeuille, comme « Vérifier (n) ». « 1/m » pendant le parcours ne compte que les limites comprises dans le filtre."] },
  },
  {
    id: "screening-run",
    title: {
      en: "“Screening up to review”",
      de: "„Screening bis zur Prüfung“",
      fr: "« Screening jusqu'à la vérification »",
    },
    body: {
      en: [
        "Under “More actions” on the dashboard. A fixed sequence: the app analyzes every site that has no result yet, optionally lets the AI answer the site questions, builds the review queue and lists what you need to look at. Nothing is decided automatically.",
        "The AI step keeps to limits: 50 requests and 50 aerial images per run by default, and it stops after three failures in a row. Without an AI provider the run skips that step.",
      ],
      de: [
        "Unter „Weitere Aktionen“ im Dashboard. Ein fester Ablauf: Die App analysiert jeden Standort ohne Ergebnis, lässt optional die KI die Standort-Fragen beantworten, stellt die Prüfliste zusammen und nennt, was du dir ansehen musst. Entschieden wird nichts automatisch.",
        "Der KI-Schritt hält Grenzen ein: ab Werk 50 Anfragen und 50 Luftbilder je Lauf, und er bricht nach drei Fehlern in Folge ab. Ohne KI-Anbieter überspringt der Lauf diesen Schritt.",
      ],
      fr: [
        "Sous « Plus d’actions » dans le tableau de bord. Un déroulé fixe : l’application analyse chaque site sans résultat, laisse si vous le souhaitez l’IA répondre aux questions sur le site, constitue la file de vérification et liste ce que vous devez regarder. Rien n’est décidé automatiquement.",
        "L’étape IA respecte des limites : 50 requêtes et 50 images aériennes par exécution par défaut, et elle s’arrête après trois échecs consécutifs. Sans fournisseur d’IA, l’exécution saute cette étape.",
      ],
    },
    more: {
      page: "ai-memo",
      label: { en: "AI features", de: "KI-Funktionen", fr: "Fonctions IA" },
    },
  },
  {
    id: "status",
    title: { en: "Review status", de: "Prüfstatus", fr: "Statut d'examen" },
    body: {
      en: [
        "Each site has a review status in the tab “Contract & notes”: “Open”, “Write”, “With conditions” or “Decline”, with a reason and your initials. It is your own decision for the file. The app never sets it and recommends nothing.",
        "Only “Decline” changes figures: the site leaves the portfolio sums, the accumulations and the underwriting capacity. It stays visible with the note “declined, not in the sums”. Four places still count it: storms on the map, a drawn corridor, the bars of the hail zone chart and the as-if history. See [what counts where](dashboard#what-counts).",
        "Your initials (up to 12 characters) are entered once under Settings → General → “Your short name”. The app has no user accounts; the initials are free text, not a sign-in.",
      ],
      de: [
        "Jeder Standort hat im Tab „Vertrag & Notizen“ einen Prüfstatus: „Offen“, „Zeichnen“, „Mit Auflagen“ oder „Ablehnen“, mit Begründung und deinem Kürzel. Er ist deine eigene Entscheidung für die Akte. Die App setzt ihn nie und empfiehlt nichts.",
        "Nur „Ablehnen“ ändert Zahlen: Der Standort fällt aus den Portfoliosummen, den Kumulationen und der Zeichnungskapazität. Er bleibt sichtbar, mit dem Vermerk „abgelehnt, nicht in den Summen“. An vier Stellen zählt er weiter mit: bei Unwettern auf der Karte, im gezeichneten Korridor, in den Balken der Hagelzonen-Verteilung und in der As-if-Historie. Siehe [Was wo mitzählt](dashboard#what-counts).",
        "Dein Kürzel (bis zu 12 Zeichen) trägst du einmal unter Einstellungen → Allgemein → „Dein Kürzel“ ein. Die App hat keine Benutzerkonten; das Kürzel ist freier Text, keine Anmeldung.",
      ],
      fr: [
        "Chaque site a un statut d’examen dans l’onglet « Contrat & notes » : « Ouvert », « Souscrire », « Avec conditions » ou « Refuser », avec un motif et vos initiales. C’est votre propre décision pour le dossier. L’application ne le fixe jamais et ne recommande rien.",
        "Seul « Refuser » modifie des chiffres : le site quitte les totaux du portefeuille, les cumuls et la capacité de souscription. Il reste visible, avec la mention « refusé, hors totaux ». Il compte encore à quatre endroits : les orages sur la carte, un corridor tracé, les barres de la répartition par zone de grêle et l’historique as-if. Voir [ce qui compte et où](dashboard#what-counts).",
        "Vos initiales (12 caractères au plus) se saisissent une fois dans Réglages → Général → « Initiales ». L’application n’a pas de comptes utilisateur ; les initiales sont un texte libre, pas une connexion.",
      ],
    },
  },
  {
    id: "contract-data",
    title: {
      en: "Contract data per site",
      de: "Vertragsdaten je Standort",
      fr: "Données de contrat par site",
    },
    body: {
      en: [
        "The same tab holds the contract data: sum insured, maximum indemnity, deductible, contract number or site ID, business type, group, sales partner and sub-portfolio. “Value per vehicle here” replaces the portfolio-wide value per vehicle for this one site.",
        "The app compares the sum insured with the counted exposure. More than 10 % above it, it notes a possible under-insurance; more than 10 % below, that the declared value is above the counted stock. Both are screening hints from the count and an average value per vehicle, not a finding of under- or over-insurance.",
      ],
      de: [
        "Derselbe Tab enthält die Vertragsdaten: Versicherungssumme, Höchstentschädigung, Selbstbehalt, Vertragsnummer oder Standort-ID, Geschäftsart, Gruppe, Vertriebspartner und Teilportfolio. „Wert je Fahrzeug hier“ ersetzt für diesen einen Standort den portfolioweiten Wert je Fahrzeug.",
        "Die App vergleicht die Versicherungssumme mit dem gezählten Exposure. Liegt dieses mehr als 10 % darüber, weist sie auf eine mögliche Unterversicherung hin; liegt es mehr als 10 % darunter, darauf, dass der deklarierte Wert über dem gezählten Bestand liegt. Beides sind Screening-Hinweise aus Zählung und Durchschnittswert je Fahrzeug, keine Feststellung von Unter- oder Überversicherung.",
      ],
      fr: [
        "Le même onglet contient les données de contrat : somme assurée, indemnité maximale, franchise, numéro de contrat ou ID du site, type d’affaire, groupe, partenaire commercial et sous-portefeuille. « Valeur par véhicule ici » remplace pour ce seul site la valeur par véhicule du portefeuille.",
        "L’application compare la somme assurée à l’exposition comptée. Si celle-ci la dépasse de plus de 10 %, elle signale une possible sous-assurance ; si elle est inférieure de plus de 10 %, que la valeur déclarée dépasse le stock compté. Ce sont des indices de screening tirés du comptage et d’une valeur moyenne par véhicule, pas un constat de sous- ou sur-assurance.",
      ],
    },
    more: {
      page: "import-format",
      label: { en: "Import format", de: "Importformat", fr: "Format d’import" },
    },
  },
  {
    id: "history",
    title: { en: "Change history", de: "Änderungsverlauf", fr: "Historique des modifications" },
    body: {
      en: [
        "The tab “Sources & history” lists what happened to a site: each analysis, a confirmed or changed boundary, a changed vehicle count, a changed business type, your answers to site questions, the mark as reviewed, every contract field with its old and new value, and each change of the review status, with initials and reason where given. The newest 500 entries per site are kept.",
        "Changes to the portfolio-wide parameters have their own log on the parameters page: who, when, old and new value, and the calibration status afterwards.",
      ],
      de: [
        "Der Tab „Quellen & Verlauf“ führt auf, was mit einem Standort geschah: jede Analyse, eine bestätigte oder geänderte Grenze, eine geänderte Fahrzeugzahl, eine geänderte Geschäftsart, deine Antworten auf Standort-Fragen, die Markierung als geprüft, jedes Vertragsfeld mit altem und neuem Wert und jede Änderung des Prüfstatus, mit Kürzel und Begründung, wo angegeben. Je Standort bleiben die neuesten 500 Einträge erhalten.",
        "Änderungen an den portfolioweiten Parametern haben ein eigenes Protokoll auf der Parameterseite: wer, wann, alter und neuer Wert und der Kalibrierungsstatus danach.",
      ],
      fr: [
        "L’onglet « Sources & historique » liste ce qui est arrivé à un site : chaque analyse, une limite confirmée ou modifiée, un nombre de véhicules modifié, un type d’affaire modifié, vos réponses aux questions sur le site, la marque « vérifié », chaque champ de contrat avec ancienne et nouvelle valeur, et chaque changement du statut d’examen, avec initiales et motif s’ils sont indiqués. Les 500 entrées les plus récentes par site sont conservées.",
        "Les modifications des paramètres du portefeuille ont leur propre historique sur la page des paramètres : qui, quand, ancienne et nouvelle valeur, et le statut de calibrage ensuite.",
      ],
    },
  },
  {
    id: "restore",
    title: { en: "Go back to an earlier value", de: "Zu einem früheren Wert zurück", fr: "Revenir à une valeur antérieure" },
    body: { en: ["The history is a record, not an undo. To go back, look up the old value there and set it again:"], de: ["Der Verlauf ist ein Protokoll, kein Rückgängig. Um zurückzugehen, lies dort den alten Wert nach und setze ihn neu:"], fr: ["L’historique est un journal, pas une annulation. Pour revenir en arrière, relevez-y l’ancienne valeur et saisissez-la de nouveau :"] },
    table: {
      head: { en: ["What", "How"], de: ["Was", "Wie"], fr: ["Quoi", "Comment"] },
      rows: { en: [["Contract field", "Enter the old value again."], ["Vehicle count", "“Change”, then “Use detected count”."], ["Boundary", "“Original boundary” under the outline in the site detail, if the button is there; it also recounts. Or “Revert to default” in the editor and save."], ["Review status", "Choose the earlier status."]], de: [["Vertragsfeld", "Den alten Wert wieder eintragen."], ["Fahrzeugzahl", "„Ändern“, dann „Erkannte Zahl nutzen“."], ["Grenze", "„Ursprüngliche Grenze“ unter dem Umriss im Standortdetail, wenn der Knopf dort steht; er zählt auch neu. Oder im Editor „Standard wiederherstellen“ und speichern."], ["Prüfstatus", "Den früheren Status wählen."]], fr: [["Champ de contrat", "Saisissez de nouveau l’ancienne valeur."], ["Nombre de véhicules", "« Modifier », puis « Utiliser le nombre détecté »."], ["Limite", "« Limite d’origine » sous le contour dans le détail du site, si le bouton s’y trouve ; il recompte aussi. Ou « Rétablir par défaut » dans l’éditeur, puis enregistrez."], ["Statut d’examen", "Choisissez le statut précédent."]] },
    },
  },
  {
    id: "many-sites",
    title: {
      en: "Working on many sites",
      de: "Viele Standorte bearbeiten",
      fr: "Traiter de nombreux sites",
    },
    body: {
      en: [
        "“Select locations” in the location list marks several sites at once. For the selection you can set the business type, “Set review status” with one reason for all, “Reanalyze”, export site reports (up to 500 at once) or delete the sites.",
        "In the dashboard table, “Columns” adds postcode, maximum indemnity, deductible, review status, image date, EAL per mille of exposure and the contract number. The choice is remembered.",
      ],
      de: [
        "„Standorte auswählen“ in der Standortliste markiert mehrere Standorte auf einmal. Für die Auswahl kannst du die Geschäftsart setzen, mit „Prüfstatus setzen“ einen Status mit einer gemeinsamen Begründung vergeben, „Neu analysieren“, Standortberichte exportieren (bis zu 500 auf einmal) oder die Standorte löschen.",
        "In der Dashboard-Tabelle ergänzt „Spalten“ PLZ, Höchstentschädigung, Selbstbehalt, Prüfstatus, Bilddatum, EAL in Promille des Exposures und die Vertragsnummer. Die Auswahl wird gemerkt.",
      ],
      fr: [
        "« Sélectionner des sites » dans la liste des sites en marque plusieurs à la fois. Pour la sélection, vous pouvez définir le type d’affaire, attribuer un statut avec « Définir le statut d'examen » et un motif commun, « Réanalyser », exporter les rapports de site (jusqu’à 500 à la fois) ou supprimer les sites.",
        "Dans le tableau du tableau de bord, « Colonnes » ajoute le code postal, l’indemnité maximale, la franchise, le statut d’examen, la date de l’image, l’EAL en pour mille de l’exposition et le numéro de contrat. Le choix est mémorisé.",
      ],
    },
  },
  {
    id: "analysis",
    title: {
      en: "Analysis in the background",
      de: "Analyse im Hintergrund",
      fr: "Analyse en arrière-plan",
    },
    body: {
      en: [
        "An analysis of many sites runs in the background, a few sites at a time, while you keep working. “Stop analysis” ends it; sites already analyzed are saved, and “Continue analysis” picks up the rest later.",
        "A re-analysis keeps what you entered: a drawn or confirmed boundary, your own vehicle count and the points set on the map, notes, review decisions, answers to site questions, the history, hand counts and earlier outlines. Vehicles are then counted, and the risk scored, on the kept boundary and count.",
      ],
      de: [
        "Die Analyse vieler Standorte läuft im Hintergrund, wenige Standorte gleichzeitig, während du weiterarbeitest. „Analyse stoppen“ beendet sie; bereits analysierte Standorte sind gespeichert, und „Analyse fortsetzen“ holt den Rest später nach.",
        "Eine Neuanalyse behält, was du eingegeben hast: eine gezeichnete oder bestätigte Grenze, deine eigene Fahrzeugzahl und die auf der Karte gesetzten Punkte, Notizen, Prüfentscheidungen, Antworten auf Standort-Fragen, den Verlauf, Handzählungen und frühere Grenzen. Gezählt und bewertet wird dann auf der behaltenen Grenze und Zahl.",
      ],
      fr: [
        "L’analyse de nombreux sites s’exécute en arrière-plan, quelques sites à la fois, pendant que vous continuez à travailler. « Arrêter l'analyse » y met fin ; les sites déjà analysés sont enregistrés, et « Poursuivre l'analyse » reprend le reste plus tard.",
        "Une nouvelle analyse conserve ce que vous avez saisi : une limite dessinée ou confirmée, votre propre nombre de véhicules et les points placés sur la carte, les notes, les décisions d’examen, les réponses aux questions sur le site, l’historique, les comptages manuels et les contours antérieurs. Le comptage et le risque reposent alors sur la limite et le nombre conservés.",
      ],
    },
  },
];

const REPORTS: Section[] = [
  {
    id: "exports",
    title: { en: "Portfolio exports", de: "Portfolio-Exporte", fr: "Exports du portefeuille" },
    body: {
      en: ["The “Export” menu on the dashboard offers five formats. Choose by who reads the result:"],
      de: ["Das Menü „Exportieren“ im Dashboard bietet fünf Formate. Wähle danach, wer das Ergebnis liest:"],
      fr: ["Le menu « Exporter » du tableau de bord propose cinq formats. Choisissez selon le lecteur :"],
    },
    figure: {
      shot: "export-menu",
      caption: {
        en: "The export menu. At the top it says what is still open; the report marks these points as provisional.",
        de: "Das Exportmenü. Oben steht, was noch offen ist; der Bericht weist diese Punkte als vorläufig aus.",
        fr: "Le menu d’export. En haut, ce qui reste ouvert ; le rapport signale ces points comme provisoires.",
      },
      legend: {
        en: [
          "What is still open. You can export anyway.",
          "Off by default: adds notes, initials and history. Check who will read the file first.",
          "For the underwriting file.",
          "For analysis, brokers and reinsurers.",
          "For other systems.",
          "For readers without the app.",
          "For colleagues with the app.",
        ],
        de: [
          "Was noch offen ist. Exportieren kannst du trotzdem.",
          "Ab Werk aus: nimmt Notizen, Kürzel und Verlauf mit. Prüfe vorher, wer die Datei liest.",
          "Für die Underwriting-Akte.",
          "Für Auswertungen, Makler und Rückversicherer.",
          "Für andere Systeme.",
          "Für Leser ohne die App.",
          "Für Kolleginnen und Kollegen mit der App.",
        ],
        fr: [
          "Ce qui reste ouvert. Vous pouvez exporter quand même.",
          "Désactivé par défaut : ajoute notes, initiales et historique. Vérifiez d’abord qui lira le fichier.",
          "Pour le dossier de souscription.",
          "Pour l’analyse, les courtiers et les réassureurs.",
          "Pour d’autres systèmes.",
          "Pour les lecteurs sans l’application.",
          "Pour les collègues qui utilisent l’application.",
        ],
      },
    },
    table: {
      head: {
        en: ["For", "Format", "What is in it"],
        de: ["Für", "Format", "Was drinsteht"],
        fr: ["Pour", "Format", "Contenu"],
      },
      rows: {
        en: [
          ["The underwriting file", "“PDF Report”", "One row per site with zone, vehicles and their source, boundary, exposure, EAL, maximum indemnity, accumulation, open review points and review status, then the accumulations and the method. The length depends on the portfolio."],
          ["Broker, reinsurer, your own analysis", "“Excel Report”", "The same figures as a workbook, with gross and net columns, method notes and the rows without a location"],
          ["Another system", "“CSV Report”", "The plain table. In English the column names stay the same between versions."],
          ["A reader without the app", "“Read-Only HTML View”", "One file that opens in any browser, without scripts and without contacting any server"],
          ["A colleague with the app", "“Portfolio file (.drm)”", "The whole portfolio. Opening it adds new sites and takes over edited boundaries; the recipient’s own edits are never overwritten."],
          ["The file of one site", "“Report” in the site detail", "See [Site report](reports#site-report)"],
        ],
        de: [
          ["Die Underwriting-Akte", "„PDF-Bericht“", "Eine Zeile je Standort mit Zone, Fahrzeugen und ihrer Quelle, Grenze, Exposure, EAL, Höchstentschädigung, Kumulation, offenen Prüfpunkten und Prüfstatus, danach die Kumulationen und die Methode. Die Länge hängt vom Portfolio ab."],
          ["Makler, Rückversicherer, eigene Auswertung", "„Excel-Bericht“", "Dieselben Zahlen als Arbeitsmappe, mit Brutto- und Nettospalten, Methodenhinweisen und den Zeilen ohne Standort"],
          ["Ein anderes System", "„CSV-Bericht“", "Die reine Tabelle. Auf Englisch bleiben die Spaltennamen zwischen Versionen gleich."],
          ["Leser ohne die App", "„Schreibgeschützte HTML-Ansicht“", "Eine Datei, die sich in jedem Browser öffnet, ohne Skripte und ohne Kontakt zu einem Server"],
          ["Kolleginnen und Kollegen mit der App", "„Portfolio-Datei (.drm)“", "Das ganze Portfolio. Beim Öffnen kommen neue Standorte dazu und bearbeitete Grenzen werden übernommen; eigene Bearbeitungen der Empfänger werden nie überschrieben."],
          ["Die Akte eines Standorts", "„Bericht“ im Standortdetail", "Siehe [Standortbericht](reports#site-report)"],
        ],
        fr: [
          ["Le dossier de souscription", "« Rapport PDF »", "Une ligne par site avec zone, véhicules et leur source, limite, exposition, EAL, indemnité maximale, cumul, points à vérifier et statut d’examen, puis les cumuls et la méthode. La longueur dépend du portefeuille."],
          ["Courtier, réassureur, votre propre analyse", "« Rapport Excel »", "Les mêmes chiffres en classeur, avec colonnes brutes et nettes, notes de méthode et lignes sans localisation"],
          ["Un autre système", "« Rapport CSV »", "Le tableau brut. En anglais, les noms de colonnes restent les mêmes d’une version à l’autre."],
          ["Un lecteur sans l’application", "« Vue HTML en lecture seule »", "Un fichier qui s’ouvre dans tout navigateur, sans script et sans contacter aucun serveur"],
          ["Un ou une collègue avec l’application", "« Fichier portefeuille (.drm) »", "Le portefeuille entier. À l’ouverture, les nouveaux sites sont ajoutés et les limites modifiées reprises ; les modifications du destinataire ne sont jamais écrasées."],
          ["Le dossier d’un site", "« Rapport » dans le détail du site", "Voir [Rapport de site](reports#site-report)"],
        ],
      },
    },
    after: {
      en: [
        "Every export carries the screening qualification. What the [columns](traceability#export-fields) prove and what [markers](traceability#markers) such as “provisional” mean is explained under traceability. You can export before the review is finished: the menu names the sites without a vehicle count and the unchecked boundaries, and the report marks them as provisional.",
        "Sites with the review status “Decline” stay in the lists but count in no portfolio sum and no accumulation; the export states how many there are. An exported storm still counts them and marks them as declined. Right after a parameter change the app finishes the recalculation before it exports.",
      ],
      de: [
        "Jeder Export trägt den Screening-Hinweis. Was die [Spalten](traceability#export-fields) belegen und was [Kennzeichen](traceability#markers) wie „vorläufig“ bedeuten, steht unter Nachvollziehbarkeit. Du kannst exportieren, bevor die Prüfung fertig ist: Das Menü nennt die Standorte ohne Fahrzeugzahl und die ungeprüften Grenzen, und der Bericht weist sie als vorläufig aus.",
        "Standorte mit dem Prüfstatus „Ablehnen“ bleiben in den Listen, zählen aber in keiner Portfoliosumme und keiner Kumulation; der Export nennt ihre Zahl. Der Export eines Unwetters zählt sie weiter mit und markiert sie als abgelehnt. Direkt nach einer Parameteränderung schließt die App erst die Neuberechnung ab und exportiert dann.",
      ],
      fr: [
        "Chaque export porte la mention de screening. Ce que prouvent les [colonnes](traceability#export-fields) et ce que signifient les [mentions](traceability#markers) comme « provisoire » est expliqué sous traçabilité. Vous pouvez exporter avant la fin de la vérification : le menu indique les sites sans nombre de véhicules et les limites non vérifiées, et le rapport les signale comme provisoires.",
        "Les sites au statut « Refuser » restent dans les listes, mais ne comptent dans aucun total du portefeuille ni cumul ; l’export en indique le nombre. L’export d’un orage les compte toujours et les marque comme refusés. Juste après une modification de paramètre, l’application termine le recalcul avant d’exporter.",
      ],
    },
  },
  {
    id: "scope",
    title: { en: "Scope and notes", de: "Umfang und Notizen", fr: "Étendue et notes" },
    body: {
      en: [
        "When a dashboard filter narrows the list, the menu asks for the scope: “Filtered selection” or “Whole portfolio”. Accumulations are always computed over the whole portfolio and shown for the selected sites, and the export says so. The portfolio file follows the same choice.",
        "“Include notes and history in report, Excel and portfolio file” is off by default. Switched on, the exports and the portfolio file also carry your notes, review reasons, initials, the change history and the log of parameter changes. The review status itself is always printed.",
      ],
      de: [
        "Schränkt ein Dashboard-Filter die Liste ein, fragt das Menü nach dem Umfang: „Gefilterte Auswahl“ oder „Ganzes Portfolio“. Kumulationen werden immer über das ganze Portfolio berechnet und für die ausgewählten Standorte gezeigt; der Export sagt das dazu. Die Portfolio-Datei folgt derselben Wahl.",
        "„Notizen und Verlauf in Bericht, Excel und Portfolio-Datei aufnehmen“ ist ab Werk aus. Eingeschaltet enthalten die Exporte und die Portfolio-Datei auch deine Notizen, Begründungen, Kürzel, den Änderungsverlauf und das Protokoll der Parameteränderungen. Der Prüfstatus selbst wird immer gedruckt.",
      ],
      fr: [
        "Lorsqu’un filtre du tableau de bord restreint la liste, le menu demande l’étendue : « Sélection filtrée » ou « Portefeuille entier ». Les cumuls sont toujours calculés sur le portefeuille entier et affichés pour les sites sélectionnés ; l’export le précise. Le fichier portefeuille suit le même choix.",
        "« Inclure notes et historique dans le rapport, Excel et le fichier portefeuille » est désactivé par défaut. Activé, les exports et le fichier portefeuille contiennent aussi vos notes, motifs, initiales, l’historique des modifications et celui des paramètres. Le statut d’examen lui-même est toujours imprimé.",
      ],
    },
  },
  {
    id: "site-report",
    title: { en: "Site report", de: "Standortbericht", fr: "Rapport de site" },
    body: {
      en: [
        "“Report” in the site detail writes a PDF for the site: the aerial image with the lot boundary, the key figures, how the hail EAL was derived, the observed hail history, open review points, and the data basis with its limitations. It runs over one or more pages, depending on how much there is to say. App version, risk model, detection model and parameter ID are printed with it.",
        "For several sites, select them in the location list and choose “Export site reports” (one PDF per site in a folder) or “Export site reports as one PDF” (one file with a contents page).",
        "An AI commentary appears in the report only when you add it with “Add to report”. It is printed as AI-generated with model and date, and it is left out again once a re-analysis has changed the figures.",
      ],
      de: [
        "„Bericht“ im Standortdetail schreibt ein PDF zum Standort: das Luftbild mit der Grundstücksgrenze, die Kennzahlen, die Herleitung der Hagel-EAL, die beobachtete Hagelhistorie, offene Prüfpunkte und die Datengrundlage mit ihren Grenzen. Er hat je nach Inhalt eine oder mehrere Seiten. App-Version, Risikomodell, Erkennungsmodell und Parameter-ID sind mit abgedruckt.",
        "Für mehrere Standorte wählst du sie in der Standortliste aus und nimmst „Standortberichte exportieren“ (ein PDF je Standort in einen Ordner) oder „Standortberichte als ein PDF exportieren“ (eine Datei mit Inhaltsverzeichnis).",
        "Ein KI-Kommentar steht nur im Bericht, wenn du ihn mit „In Bericht übernehmen“ hinzufügst. Er wird als KI-erzeugt mit Modell und Datum gedruckt und entfällt wieder, sobald eine Neuanalyse die Zahlen geändert hat.",
      ],
      fr: [
        "« Rapport » dans le détail du site écrit un PDF pour le site : l’image aérienne avec la limite du terrain, les chiffres clés, le calcul de l’EAL grêle, l’historique de grêle observé, les points à vérifier et la base de données avec ses limites. Il compte une ou plusieurs pages selon le contenu. Version de l’application, modèle de risque, modèle de détection et ID des paramètres y sont imprimés.",
        "Pour plusieurs sites, sélectionnez-les dans la liste des sites et choisissez « Exporter les rapports de site » (un PDF par site dans un dossier) ou « Exporter les rapports de site en un seul PDF » (un fichier avec sommaire).",
        "Un commentaire IA ne figure dans le rapport que si vous l’ajoutez avec « Reprendre dans le rapport ». Il est imprimé comme généré par IA, avec modèle et date, et disparaît dès qu’une nouvelle analyse a modifié les chiffres.",
      ],
    },
  },
  {
    id: "renewal",
    title: {
      en: "Renewal: “Update existing book”",
      de: "Erneuerung: „Bestand aktualisieren“",
      fr: "Renouvellement : « Mettre à jour le portefeuille »",
    },
    body: {
      en: [
        "At renewal you import the new list with the target “Update existing book”. The app overwrites the contract data of matching sites: sum insured, value per vehicle, maximum indemnity, deductible, declared vehicles, business type, group, sales partner, sub-portfolio and contract number, and the answers on hail protection from the file. Boundaries, counts, corrections, notes and review decisions stay, and an empty cell keeps the stored value.",
        "Rows are matched in this order: same contract number or site ID, same internal ID, same address, same name. A row that fits several sites is not assigned, and the preview shows for each row how it matched. Rows without a match are added as new sites. Sites the file does not name are listed as possible departures; they stay unless you tick them and confirm the removal.",
        "Each changed field goes into the site’s history with its old and new value. A changed sum insured or value per vehicle rescores the site on its stored count and boundary.",
      ],
      de: [
        "Zur Erneuerung importierst du die neue Liste mit dem Ziel „Bestand aktualisieren“. Die App überschreibt die Vertragsdaten passender Standorte: Versicherungssumme, Wert je Fahrzeug, Höchstentschädigung, Selbstbehalt, gemeldete Fahrzeuge, Geschäftsart, Gruppe, Vertriebspartner, Teilportfolio und Vertragsnummer, dazu die Angaben zum Hagelschutz aus der Datei. Grenzen, Zählungen, Korrekturen, Notizen und Prüfentscheidungen bleiben, und eine leere Zelle behält den gespeicherten Wert.",
        "Zeilen werden in dieser Reihenfolge zugeordnet: gleiche Vertragsnummer oder Standort-ID, gleiche interne ID, gleiche Adresse, gleicher Name. Eine Zeile, die zu mehreren Standorten passt, wird nicht zugeordnet, und die Vorschau zeigt je Zeile, wie sie zugeordnet wurde. Zeilen ohne Treffer kommen als neue Standorte dazu. Standorte, die in der Datei fehlen, stehen als mögliche Abgänge in einer Liste; sie bleiben, solange du sie nicht markierst und das Entfernen bestätigst.",
        "Jedes geänderte Feld steht mit altem und neuem Wert im Verlauf des Standorts. Eine geänderte Versicherungssumme oder ein geänderter Wert je Fahrzeug bewertet den Standort auf gespeicherter Zählung und Grenze neu.",
      ],
      fr: [
        "Au renouvellement, vous importez la nouvelle liste avec la cible « Mettre à jour le portefeuille ». L’application remplace les données de contrat des sites correspondants : somme assurée, valeur par véhicule, indemnité maximale, franchise, véhicules déclarés, type d’affaire, groupe, partenaire commercial, sous-portefeuille et numéro de contrat, ainsi que les réponses du fichier sur la protection anti-grêle. Limites, comptages, corrections, notes et décisions d’examen restent, et une cellule vide conserve la valeur enregistrée.",
        "Les lignes sont rapprochées dans cet ordre : même numéro de contrat ou ID du site, même ID interne, même adresse, même nom. Une ligne qui correspond à plusieurs sites n’est pas attribuée, et l’aperçu montre pour chaque ligne comment elle a été rapprochée. Les lignes sans correspondance sont ajoutées comme nouveaux sites. Les sites absents du fichier sont listés comme départs possibles ; ils restent tant que vous ne les cochez pas et ne confirmez pas la suppression.",
        "Chaque champ modifié figure dans l’historique du site avec ancienne et nouvelle valeur. Une somme assurée ou une valeur par véhicule modifiée réévalue le site sur le comptage et la limite enregistrés.",
      ],
    },
    figure: {
      shot: "renewal-preview",
      caption: {
        en: "The preview of a renewal file with four rows. Names and contract data are made up.",
        de: "Die Vorschau einer Erneuerungsdatei mit vier Zeilen. Namen und Vertragsdaten sind erfunden.",
        fr: "L’aperçu d’un fichier de renouvellement de quatre lignes. Noms et données de contrat sont fictifs.",
      },
      legend: {
        en: [
          "A matched site: old and new value of each changed field.",
          "A matched site without changes.",
          "No match: the row is added as a new site.",
          "Sites the file does not name. Tick only those that should be removed.",
        ],
        de: [
          "Ein zugeordneter Standort: alter und neuer Wert jedes geänderten Felds.",
          "Ein zugeordneter Standort ohne Änderung.",
          "Kein Treffer: Die Zeile kommt als neuer Standort dazu.",
          "Standorte, die in der Datei fehlen. Markiere nur, was entfernt werden soll.",
        ],
        fr: [
          "Un site rapproché : ancienne et nouvelle valeur de chaque champ modifié.",
          "Un site rapproché sans modification.",
          "Aucune correspondance : la ligne est ajoutée comme nouveau site.",
          "Les sites absents du fichier. Ne cochez que ceux à supprimer.",
        ],
      },
    },
    more: {
      page: "import-format",
      label: { en: "Import format", de: "Importformat", fr: "Format d’import" },
    },
  },
  {
    id: "renewal-steps",
    title: { en: "A renewal, step by step", de: "Eine Erneuerung, Schritt für Schritt", fr: "Un renouvellement, étape par étape" },
    body: {
      en: ["Save last year’s state first. After the import the app cannot restore the old contract data as a whole:"],
      de: ["Speichere zuerst den Stand des Vorjahres. Nach dem Import kann die App die alten Vertragsdaten nicht als Ganzes wiederherstellen:"],
      fr: ["Enregistrez d’abord l’état de l’an dernier. Après l’import, l’application ne peut pas rétablir l’ensemble des anciennes données de contrat :"],
    },
    list: {
      en: [
        "Open the portfolio and choose “More actions” → “Save snapshot”.",
        "Import the new list with the target “Update existing book”.",
        "Check the preview: rows that are not assigned, changed values and the sites that are missing from the file.",
        "Note the missing sites now. The app lists them only in this dialog. Sites you do not remove stay with last year’s contract data and count in every sum.",
        "Analyze sites whose aerial image is outdated again. The import itself recounts nothing.",
        "Open “More actions” → “Compare”, choose the snapshot and export the comparison to Excel for the file.",
      ],
      de: [
        "Öffne das Portfolio und wähle „Weitere Aktionen“ → „Stand speichern“.",
        "Importiere die neue Liste mit dem Ziel „Bestand aktualisieren“.",
        "Prüfe die Vorschau: nicht zugeordnete Zeilen, geänderte Werte und die Standorte, die in der Datei fehlen.",
        "Notiere die fehlenden Standorte jetzt. Die App listet sie nur in diesem Dialog. Was du nicht entfernst, bleibt mit den Vertragsdaten des Vorjahres und zählt in jeder Summe.",
        "Analysiere Standorte mit veraltetem Luftbild neu. Der Import selbst zählt nichts neu.",
        "Öffne „Weitere Aktionen“ → „Vergleichen“, wähle den gespeicherten Stand und exportiere den Vergleich als Excel für die Akte.",
      ],
      fr: [
        "Ouvrez le portefeuille et choisissez « Plus d’actions » → « Enregistrer l’état ».",
        "Importez la nouvelle liste avec la cible « Mettre à jour le portefeuille ».",
        "Contrôlez l’aperçu : lignes non attribuées, valeurs modifiées et sites absents du fichier.",
        "Notez maintenant les sites absents. L’application ne les liste que dans cette boîte de dialogue. Ceux que vous ne supprimez pas gardent les données de l’an dernier et comptent dans tous les totaux.",
        "Relancez l’analyse des sites dont l’image aérienne est ancienne. L’import lui-même ne recompte rien.",
        "Ouvrez « Plus d’actions » → « Comparer », choisissez l’état enregistré et exportez la comparaison vers Excel pour le dossier.",
      ],
    },
  },
  {
    id: "compare",
    title: { en: "Compare two states", de: "Zwei Stände vergleichen", fr: "Comparer deux états" },
    body: {
      en: [
        "“Compare” under “More actions” compares the active portfolio site by site with a saved snapshot or with another portfolio, for example last year’s. Use “Save snapshot” before you change parameters or boundaries, then open the comparison again.",
        "Sites are matched as in a renewal: by contract number, then internal ID, address and name. A site that fits several others is not paired. Per site you see the change in vehicles, EAL, hail zone, exposure, sum insured, maximum indemnity, deductible and the exposure of its accumulation; the totals show before and after. The comparison exports to Excel.",
      ],
      de: [
        "„Vergleichen“ unter „Weitere Aktionen“ vergleicht das aktive Portfolio je Standort mit einem gespeicherten Stand oder einem anderen Portfolio, etwa dem des Vorjahres. Nimm „Stand speichern“, bevor du Parameter oder Grenzen änderst, und öffne den Vergleich danach erneut.",
        "Standorte werden wie bei der Erneuerung zugeordnet: über die Vertragsnummer, dann interne ID, Adresse und Name. Ein Standort, der zu mehreren passt, wird nicht zugeordnet. Je Standort siehst du die Änderung von Fahrzeugen, EAL, Hagelzone, Exposure, Versicherungssumme, Höchstentschädigung, Selbstbehalt und des Exposures seiner Kumulation; die Summen zeigen vorher und nachher. Der Vergleich lässt sich als Excel exportieren.",
      ],
      fr: [
        "« Comparer » sous « Plus d’actions » compare le portefeuille actif site par site avec un état enregistré ou un autre portefeuille, par exemple celui de l’an dernier. Utilisez « Enregistrer l’état » avant de modifier des paramètres ou des limites, puis rouvrez la comparaison.",
        "Les sites sont rapprochés comme au renouvellement : par numéro de contrat, puis ID interne, adresse et nom. Un site qui correspond à plusieurs autres n’est pas apparié. Pour chaque site, vous voyez la variation des véhicules, de l’EAL, de la zone de grêle, de l’exposition, de la somme assurée, de l’indemnité maximale, de la franchise et de l’exposition de son cumul ; les totaux montrent l’avant et l’après. La comparaison s’exporte vers Excel.",
      ],
    },
  },
  {
    id: "map-image",
    title: { en: "Map image", de: "Kartenbild", fr: "Image de la carte" },
    body: {
      en: ["“Save image” stores the map as it is shown as a PNG file; “Copy image” puts it on the clipboard for a mail or a slide."],
      de: ["„Bild speichern“ legt die Karte, wie sie gezeigt wird, als PNG-Datei ab; „Bild kopieren“ legt sie in die Zwischenablage, etwa für eine Mail oder eine Folie."],
      fr: ["« Enregistrer l’image » enregistre la carte telle qu’elle est affichée en fichier PNG ; « Copier l’image » la place dans le presse-papiers, pour un courriel ou une diapositive."],
    },
  },
];

function page(sections: Section[]): Localized<React.ReactNode> {
  const render = (lang: Lang): React.ReactNode => <Sections sections={sections} lang={lang} />;
  return { en: render("en"), de: render("de"), fr: render("fr") };
}

export const BOUNDARIES_PAGE = page(BOUNDARIES);
export const REVIEW_PAGE = page(REVIEW);
export const REPORTS_PAGE = page(REPORTS);
