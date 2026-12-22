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
        "The app starts at the address point. Where the cadastre publishes addresses and the point lies on a road or on a neighbouring plot, it moves to the parcel with the dealership’s address. A road parcel is never the start.",
        "From there the site grows one neighbouring parcel at a time. A model weighs what speaks for one site: the shared border and what stands on it (hedge, wall, open ground), a building across both parcels, vehicles and their rows on the aerial image, the house number and the land use. Roads never join; housing, farmland and woodland weigh against joining.",
        "If no parcel or no vehicles are found, the app falls back, in this order, to the outline of the detected vehicles, a dealer area from OpenStreetMap, the parcel at the point or an estimated circle. Every fallback is marked for review.",
        "If the site’s image series was scanned, a new analysis also uses the archived images: a parcel that was hardly ever in use leaves, and a neighbouring parcel that was in use on most images joins.",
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
        "All 16 German states publish parcels the app can read. What comes with them differs: addresses in twelve states, land use in eleven. Bavaria has no open parcel data as shapes; the app traces the parcels from the official parcel map, accurate to about half a metre and without addresses. In Berlin, Bremen and Saarland only the shapes are available.",
        "Outside Germany the app has no parcels: the result is the vehicle outline, an OpenStreetMap dealer area or the circle, and it goes to review.",
        "When a state’s cadastre service does not answer, the analysis says that the cadastre was unreachable and asks to re-analyse later, instead of reporting that there are no parcels. Near a state border the app asks the neighbouring states at the same time and takes the one that holds the point.",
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
    body: {
      en: [
        "Each boundary carries a confidence, for example 75 %. It is a fixed value per method to compare proposals, not a probability: 75 % does not mean that three of four outlines are right.",
        "A site assembled from parcels without doubt gets 75 %, with a doubtful neighbouring parcel 60 %. The fallbacks get less, the circle 10 %. A boundary you picked or drew by hand counts as 100 %.",
        "Below the review threshold (70 % by default) a boundary is marked “Check boundary”. The app names the reason, for example:",
      ],
      de: [
        "Jede Grenze trägt eine Sicherheit, etwa 75 %. Das ist ein fester Wert je Verfahren, um Vorschläge zu vergleichen, keine Wahrscheinlichkeit: 75 % heißt nicht, dass drei von vier Grenzen stimmen.",
        "Ein Standort aus Flurstücken ohne Zweifel bekommt 75 %, mit einem unsicheren Nachbarflurstück 60 %. Die Ausweichlösungen bekommen weniger, der Kreis 10 %. Eine Grenze, die du von Hand gewählt oder gezeichnet hast, zählt als 100 %.",
        "Unter der Prüfschwelle (ab Werk 70 %) wird eine Grenze mit „Grenze prüfen“ markiert. Die App nennt den Grund, zum Beispiel:",
      ],
      fr: [
        "Chaque limite porte une confiance, par exemple 75 %. C’est une valeur fixe par méthode pour comparer les propositions, pas une probabilité : 75 % ne signifie pas que trois contours sur quatre sont justes.",
        "Un site assemblé à partir de parcelles sans doute obtient 75 %, avec une parcelle voisine incertaine 60 %. Les solutions de repli obtiennent moins, le cercle 10 %. Une limite choisie ou dessinée à la main compte pour 100 %.",
        "Sous le seuil de vérification (70 % par défaut), une limite est marquée « Vérifier la limite ». L’application en donne le motif, par exemple :",
      ],
    },
    list: {
      en: [
        "the point lies outside the boundary, or beside the lot with the vehicles",
        "a row of vehicles stands just outside",
        "the site reaches beyond the aerial image",
        "winter image: vehicles in shadow may be missing",
        "the aerial image is several years old",
        "the cadastre did not return every parcel",
        "only an estimated boundary (circle)",
      ],
      de: [
        "der Punkt liegt außerhalb der Grenze oder neben dem Gelände mit den Fahrzeugen",
        "eine Fahrzeugreihe steht knapp außerhalb",
        "der Standort reicht über das Luftbild hinaus",
        "Winterbild: Fahrzeuge im Schatten können fehlen",
        "das Luftbild ist mehrere Jahre alt",
        "das Kataster hat nicht alle Flurstücke geliefert",
        "nur eine geschätzte Grenze (Kreis)",
      ],
      fr: [
        "le point se trouve hors de la limite ou à côté du terrain où sont les véhicules",
        "une rangée de véhicules se trouve juste à l’extérieur",
        "le site dépasse l’image aérienne",
        "image d’hiver : des véhicules à l’ombre peuvent manquer",
        "l’image aérienne date de plusieurs années",
        "le cadastre n’a pas renvoyé toutes les parcelles",
        "seulement une limite estimée (cercle)",
      ],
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
        "“Confirm boundary” keeps the outline and clears the mark. A confirmed boundary stays through every later analysis. It means that you checked it on the image, not that it was surveyed.",
        "The app keeps its other proposals, such as “Sure parcels only”, “With doubtful neighboring parcels” or “Vehicle outline”. “Use this” replaces the boundary; the vehicles are recounted inside it, and you can undo the change.",
        "“Edit on map” opens three tools that can be mixed:",
      ],
      de: [
        "„Grenze bestätigen“ behält die Grenze und entfernt die Markierung. Eine bestätigte Grenze bleibt bei jeder späteren Analyse erhalten. Bestätigt heißt: am Bild geprüft, nicht vermessen.",
        "Die App behält ihre anderen Vorschläge, etwa „Nur sichere Flurstücke“, „Mit unsicheren Nachbarflurstücken“ oder „Fahrzeug-Umriss“. „Übernehmen“ ersetzt die Grenze; die Fahrzeuge werden darin neu gezählt, und du kannst die Änderung rückgängig machen.",
        "„Auf Karte bearbeiten“ öffnet drei Werkzeuge, die sich mischen lassen:",
      ],
      fr: [
        "« Confirmer la limite » conserve le contour et retire la marque. Une limite confirmée est gardée lors de chaque analyse ultérieure. Confirmée signifie vérifiée sur l’image, pas mesurée par un géomètre.",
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
    id: "accuracy",
    title: { en: "How good it is", de: "Wie gut sie ist", fr: "Quelle qualité" },
    body: {
      en: [
        "On 45 dealerships drawn at random and outlined by hand without seeing the app’s result (December 2026), 36 boundaries were fine: at most a quarter of the lot missing and at most a quarter too much. Of the nine that were not, eight were marked for review. For 39 of the 45, the result or one of the offered alternatives was fine.",
        "With the image series scanned, 38 of the 45 were fine; two sites more are too few to state a rate. On the 159 sites the rules were tuned on, 131 are fine, which flatters the method.",
        "Roughly four in five boundaries fit, and nearly all of the others are marked. That is what the review is for.",
      ],
      de: [
        "An 45 zufällig gezogenen Autohäusern, deren Gelände von Hand eingezeichnet wurde, ohne das Ergebnis der App zu sehen (Dezember 2026), passten 36 Grenzen: höchstens ein Viertel des Geländes fehlte und höchstens ein Viertel war zu viel. Von den neun übrigen waren acht zur Prüfung markiert. Bei 39 der 45 passte das Ergebnis oder einer der angebotenen Vorschläge.",
        "Mit gescannter Bildreihe passten 38 der 45; zwei Standorte mehr sind zu wenige für eine Quote. An den 159 Standorten, an denen die Regeln eingestellt wurden, passen 131, was das Verfahren zu gut aussehen lässt.",
        "Etwa vier von fünf Grenzen passen, und fast alle übrigen sind markiert. Dafür gibt es die Prüfung.",
      ],
      fr: [
        "Sur 45 concessions tirées au hasard et dont le terrain a été tracé à la main sans voir le résultat de l’application (décembre 2026), 36 limites convenaient : au plus un quart du terrain manquant et au plus un quart en trop. Sur les neuf autres, huit étaient marquées à vérifier. Pour 39 des 45, le résultat ou l’une des propositions offertes convenait.",
        "Avec la série d’images analysée, 38 des 45 convenaient ; deux sites de plus, c’est trop peu pour annoncer un taux. Sur les 159 sites qui ont servi à régler les règles, 131 conviennent, ce qui avantage la méthode.",
        "Environ quatre limites sur cinq conviennent, et presque toutes les autres sont marquées. C’est à cela que sert la vérification.",
      ],
    },
  },
  {
    id: "limitations",
    title: { en: "Limitations", de: "Grenzen des Verfahrens", fr: "Limites de la méthode" },
    body: {
      en: [
        "A second building of the same dealer under another house number is usually left out. A parcel larger than the lot, such as a retail park or a shared plot, cannot be divided, and a row of cars on the neighbour’s parcel stays outside, because the result consists of whole parcels. A wrong address point is not always corrected. Vehicles under trees, in shadow or indoors are not seen, and the aerial image can be older than the site as it is today.",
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
    body: {
      en: [
        "After an analysis the app collects what a person should look at. The button “Review (n)” on the dashboard and the notice on the map open the same queue, with the highest hail EAL first. Filter and search do not apply to it.",
        "A site enters the queue for one of these reasons:",
      ],
      de: [
        "Nach einer Analyse sammelt die App, was sich ein Mensch ansehen sollte. Die Schaltfläche „Prüfen (n)“ im Dashboard und der Hinweis auf der Karte öffnen dieselbe Liste, die höchste Hagel-EAL zuerst. Filter und Suche gelten dort nicht.",
        "Ein Standort kommt aus einem dieser Gründe in die Liste:",
      ],
      fr: [
        "Après une analyse, l’application rassemble ce qu’une personne devrait regarder. Le bouton « Vérifier (n) » du tableau de bord et l’avis sur la carte ouvrent la même file, l’EAL grêle la plus élevée en premier. Le filtre et la recherche ne s’y appliquent pas.",
        "Un site entre dans la file pour l’un de ces motifs :",
      ],
    },
    list: {
      en: [
        "“Check lot boundary”: the boundary is marked for review.",
        "“Aerial image outdated”: the counted image is two years old or more.",
        "“Underwriting notice”: a notice of the highest severity, such as a maximum indemnity that is reached.",
        "“Deviation from the hand count”: the detector is more than 20 % off your own count.",
        "“Boundary does not fit according to the image check” and “Aerial image unusable”: observations of the optional AI image check, shown with model and date.",
      ],
      de: [
        "„Grundstücksgrenze prüfen“: Die Grenze ist zur Prüfung markiert.",
        "„Luftbild veraltet“: Das gezählte Bild ist zwei Jahre alt oder älter.",
        "„Underwriting-Hinweis“: ein Hinweis der höchsten Stufe, etwa eine erreichte Höchstentschädigung.",
        "„Abweichung zur Handzählung“: Die Erkennung weicht um mehr als 20 % von deiner eigenen Zählung ab.",
        "„Grenze passt laut Bildprüfung nicht“ und „Luftbild unbrauchbar“: Beobachtungen der optionalen KI-Bildprüfung, mit Modell und Datum.",
      ],
      fr: [
        "« Vérifier la limite du terrain » : la limite est marquée à vérifier.",
        "« Image aérienne ancienne » : l’image comptée a deux ans ou plus.",
        "« Note de souscription » : une note du niveau le plus élevé, par exemple une indemnité maximale atteinte.",
        "« Écart avec le comptage à la main » : le détecteur s’écarte de plus de 20 % de votre propre comptage.",
        "« La limite ne correspond pas selon le contrôle de l’image » et « Image aérienne inutilisable » : observations du contrôle d’image IA facultatif, avec modèle et date.",
      ],
    },
    after: {
      en: [
        "A review point changes no figure; it only puts the site in the queue. In the run you choose “Confirm boundary · next”, “Reviewed · next”, “Correct boundary”, “Skip” or “Re-analyze”. A site leaves the queue once it is marked as reviewed and comes back after a new analysis, a new boundary, a new count or a newer observation.",
      ],
      de: [
        "Ein Prüfpunkt ändert keine Zahl; er setzt den Standort nur auf die Liste. Im Durchlauf wählst du „Grenze bestätigen · weiter“, „Geprüft · weiter“, „Grenze korrigieren“, „Überspringen“ oder „Neu analysieren“. Ein Standort verlässt die Liste, sobald er als geprüft markiert ist, und kehrt nach einer neuen Analyse, einer neuen Grenze, einer neuen Zählung oder einer neueren Beobachtung zurück.",
      ],
      fr: [
        "Un point à vérifier ne modifie aucun chiffre ; il place seulement le site dans la file. Pendant la revue, vous choisissez « Confirmer la limite · suivant », « Vérifié · suivant », « Corriger la limite », « Passer » ou « Réanalyser ». Un site quitte la file une fois marqué comme vérifié et y revient après une nouvelle analyse, une nouvelle limite, un nouveau comptage ou une observation plus récente.",
      ],
    },
    more: {
      page: "boundaries",
      label: { en: "Lot boundaries", de: "Grundstücksgrenzen", fr: "Limites de terrain" },
    },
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
        "Under “More actions” on the dashboard. A fixed sequence: the app analyses every site that has no result yet, optionally lets the AI answer the site questions, builds the review queue and lists what you need to look at. Nothing is decided automatically.",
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
        "Your initials are entered once under Settings → General → “Your short name”. The app has no user accounts; the initials are free text, not a sign-in.",
      ],
      de: [
        "Jeder Standort hat im Tab „Vertrag & Notizen“ einen Prüfstatus: „Offen“, „Zeichnen“, „Mit Auflagen“ oder „Ablehnen“, mit Begründung und deinem Kürzel. Er ist deine eigene Entscheidung für die Akte. Die App setzt ihn nie und empfiehlt nichts.",
        "Dein Kürzel trägst du einmal unter Einstellungen → Allgemein → „Dein Kürzel“ ein. Die App hat keine Benutzerkonten; das Kürzel ist freier Text, keine Anmeldung.",
      ],
      fr: [
        "Chaque site a un statut d’examen dans l’onglet « Contrat & notes » : « Ouvert », « Souscrire », « Avec conditions » ou « Refuser », avec un motif et vos initiales. C’est votre propre décision pour le dossier. L’application ne le fixe jamais et ne recommande rien.",
        "Vos initiales se saisissent une fois dans Réglages → Général → « Initiales ». L’application n’a pas de comptes utilisateur ; les initiales sont un texte libre, pas une connexion.",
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
        "Die App vergleicht die Versicherungssumme mit der gezählten Exposure. Liegt diese mehr als 10 % darüber, weist sie auf eine mögliche Unterversicherung hin; liegt sie mehr als 10 % darunter, darauf, dass der deklarierte Wert über dem gezählten Bestand liegt. Beides sind Screening-Hinweise aus Zählung und Durchschnittswert je Fahrzeug, keine Feststellung von Unter- oder Überversicherung.",
      ],
      fr: [
        "Le même onglet contient les données de contrat : somme assurée, indemnité maximale, franchise, numéro de contrat ou ID du site, type d’activité, groupe, partenaire commercial et sous-portefeuille. « Valeur par véhicule ici » remplace pour ce seul site la valeur par véhicule du portefeuille.",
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
        "The tab “Sources & history” lists what happened to a site: each analysis, a confirmed or changed boundary, a changed vehicle count, a changed business type, the mark as reviewed, every contract field with its old and new value, and each change of the review status, with initials and reason where given. The newest 500 entries per site are kept.",
        "Changes to the portfolio-wide parameters have their own log on the parameters page: who, when, old and new value, and the calibration status afterwards.",
      ],
      de: [
        "Der Tab „Quellen & Verlauf“ führt auf, was mit einem Standort geschah: jede Analyse, eine bestätigte oder geänderte Grenze, eine geänderte Fahrzeugzahl, eine geänderte Geschäftsart, die Markierung als geprüft, jedes Vertragsfeld mit altem und neuem Wert und jede Änderung des Prüfstatus, mit Kürzel und Begründung, wo angegeben. Je Standort bleiben die neuesten 500 Einträge erhalten.",
        "Änderungen an den portfolioweiten Parametern haben ein eigenes Protokoll auf der Parameterseite: wer, wann, alter und neuer Wert und der Kalibrierungsstatus danach.",
      ],
      fr: [
        "L’onglet « Sources & historique » liste ce qui est arrivé à un site : chaque analyse, une limite confirmée ou modifiée, un nombre de véhicules modifié, un type d’activité modifié, la marque « vérifié », chaque champ de contrat avec ancienne et nouvelle valeur, et chaque changement du statut d’examen, avec initiales et motif s’ils sont indiqués. Les 500 entrées les plus récentes par site sont conservées.",
        "Les modifications des paramètres du portefeuille ont leur propre historique sur la page des paramètres : qui, quand, ancienne et nouvelle valeur, et le statut de calibrage ensuite.",
      ],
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
        "In der Dashboard-Tabelle ergänzt „Spalten“ PLZ, Höchstentschädigung, Selbstbehalt, Prüfstatus, Bilddatum, EAL in Promille der Exposure und die Vertragsnummer. Die Auswahl wird gemerkt.",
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
        "An analysis of many sites runs in the background, a few sites at a time, while you keep working. “Stop analysis” ends it; sites already analysed are saved, and “Continue analysis” picks up the rest later.",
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
      en: ["The “Export” menu on the dashboard offers five formats:"],
      de: ["Das Menü „Exportieren“ im Dashboard bietet fünf Formate:"],
      fr: ["Le menu « Exporter » du tableau de bord propose cinq formats :"],
    },
    list: {
      en: [
        "“PDF Report”: one row per site with zone, vehicles and their source, boundary, exposure, EAL, maximum indemnity, accumulation, open review points and review status, followed by the accumulation table. Made for the underwriting file.",
        "“Excel Report”: the same figures as a workbook, with gross and net columns and the method notes.",
        "“CSV Report”: the plain table for other systems.",
        "“Read-Only HTML View”: one file that opens in any browser, without scripts and without contacting any server.",
        "“Portfolio file (.drm)”: the whole portfolio for a colleague who uses the app. Opening it adds new sites and takes over edited boundaries; the recipient’s own edits are never overwritten.",
      ],
      de: [
        "„PDF-Bericht“: eine Zeile je Standort mit Zone, Fahrzeugen und ihrer Quelle, Grenze, Exposure, EAL, Höchstentschädigung, Kumulation, offenen Prüfpunkten und Prüfstatus, danach die Kumulationstabelle. Gedacht für die Underwriting-Akte.",
        "„Excel-Bericht“: dieselben Zahlen als Arbeitsmappe, mit Brutto- und Nettospalten und den Methodenhinweisen.",
        "„CSV-Bericht“: die reine Tabelle für andere Systeme.",
        "„Schreibgeschützte HTML-Ansicht“: eine Datei, die sich in jedem Browser öffnet, ohne Skripte und ohne Kontakt zu einem Server.",
        "„Portfolio-Datei (.drm)“: das ganze Portfolio für eine Kollegin oder einen Kollegen mit der App. Beim Öffnen kommen neue Standorte dazu und bearbeitete Grenzen werden übernommen; eigene Bearbeitungen der Empfänger werden nie überschrieben.",
      ],
      fr: [
        "« Rapport PDF » : une ligne par site avec zone, véhicules et leur source, limite, exposition, EAL, indemnité maximale, cumul, points à vérifier et statut d’examen, suivie du tableau des cumuls. Conçu pour le dossier de souscription.",
        "« Rapport Excel » : les mêmes chiffres en classeur, avec colonnes brutes et nettes et les notes de méthode.",
        "« Rapport CSV » : le tableau brut pour d’autres systèmes.",
        "« Vue HTML en lecture seule » : un fichier qui s’ouvre dans tout navigateur, sans script et sans contacter aucun serveur.",
        "« Fichier portefeuille (.drm) » : le portefeuille entier pour un ou une collègue qui utilise l’application. À l’ouverture, les nouveaux sites sont ajoutés et les limites modifiées reprises ; les modifications du destinataire ne sont jamais écrasées.",
      ],
    },
    after: {
      en: [
        "Every export carries the screening qualification. Before an export the app says how many boundaries are unchecked; the report marks those points as provisional.",
      ],
      de: [
        "Jeder Export trägt den Screening-Hinweis. Vor einem Export nennt die App, wie viele Grenzen ungeprüft sind; der Bericht weist diese Punkte als vorläufig aus.",
      ],
      fr: [
        "Chaque export porte la mention de screening. Avant un export, l’application indique combien de limites ne sont pas vérifiées ; le rapport signale ces points comme provisoires.",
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
        "“Report” in the site detail writes a one-page PDF: the aerial image with the lot boundary, the key figures, how the hail EAL was derived, the observed hail history, open review points, and the data basis with its limitations.",
        "For several sites, select them in the location list and choose “Export site reports” (one PDF per site in a folder) or “Export site reports as one PDF” (one file with a contents page).",
        "An AI commentary appears in the report only when you add it with “Add to report”. It is printed as AI-generated with model and date, and it is left out again once a re-analysis has changed the figures.",
      ],
      de: [
        "„Bericht“ im Standortdetail schreibt ein einseitiges PDF: das Luftbild mit der Grundstücksgrenze, die Kennzahlen, die Herleitung der Hagel-EAL, die beobachtete Hagelhistorie, offene Prüfpunkte und die Datengrundlage mit ihren Grenzen.",
        "Für mehrere Standorte wählst du sie in der Standortliste aus und nimmst „Standortberichte exportieren“ (ein PDF je Standort in einen Ordner) oder „Standortberichte als ein PDF exportieren“ (eine Datei mit Inhaltsverzeichnis).",
        "Ein KI-Kommentar steht nur im Bericht, wenn du ihn mit „In Bericht übernehmen“ hinzufügst. Er wird als KI-erzeugt mit Modell und Datum gedruckt und entfällt wieder, sobald eine Neuanalyse die Zahlen geändert hat.",
      ],
      fr: [
        "« Rapport » dans le détail du site écrit un PDF d’une page : l’image aérienne avec la limite du terrain, les chiffres clés, le calcul de l’EAL grêle, l’historique de grêle observé, les points à vérifier et la base de données avec ses limites.",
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
        "At renewal you import the new list with the target “Update existing book”. The app overwrites the contract data of matching sites: sum insured, maximum indemnity, deductible, business type, group, sales partner and sub-portfolio. Boundaries, counts, corrections, notes and review decisions stay, and an empty cell keeps the stored value.",
        "Rows are matched in this order: same contract number or site ID, same internal ID, same address, same name. A row that fits several sites is not assigned, and the preview shows for each row how it matched. Rows without a match are added as new sites. Sites the file does not name are listed as possible departures; they stay unless you tick them and confirm the removal.",
        "Each changed field goes into the site’s history with its old and new value. A changed sum insured rescores the site on its stored count and boundary.",
      ],
      de: [
        "Zur Erneuerung importierst du die neue Liste mit dem Ziel „Bestand aktualisieren“. Die App überschreibt die Vertragsdaten passender Standorte: Versicherungssumme, Höchstentschädigung, Selbstbehalt, Geschäftsart, Gruppe, Vertriebspartner und Teilportfolio. Grenzen, Zählungen, Korrekturen, Notizen und Prüfentscheidungen bleiben, und eine leere Zelle behält den gespeicherten Wert.",
        "Zeilen werden in dieser Reihenfolge zugeordnet: gleiche Vertragsnummer oder Standort-ID, gleiche interne ID, gleiche Adresse, gleicher Name. Eine Zeile, die zu mehreren Standorten passt, wird nicht zugeordnet, und die Vorschau zeigt je Zeile, wie sie zugeordnet wurde. Zeilen ohne Treffer kommen als neue Standorte dazu. Standorte, die in der Datei fehlen, stehen als mögliche Abgänge in einer Liste; sie bleiben, solange du sie nicht markierst und das Entfernen bestätigst.",
        "Jedes geänderte Feld steht mit altem und neuem Wert im Verlauf des Standorts. Eine geänderte Versicherungssumme bewertet den Standort auf gespeicherter Zählung und Grenze neu.",
      ],
      fr: [
        "Au renouvellement, vous importez la nouvelle liste avec la cible « Mettre à jour le portefeuille ». L’application remplace les données de contrat des sites correspondants : somme assurée, indemnité maximale, franchise, type d’activité, groupe, partenaire commercial et sous-portefeuille. Limites, comptages, corrections, notes et décisions d’examen restent, et une cellule vide conserve la valeur enregistrée.",
        "Les lignes sont rapprochées dans cet ordre : même numéro de contrat ou ID du site, même ID interne, même adresse, même nom. Une ligne qui correspond à plusieurs sites n’est pas attribuée, et l’aperçu montre pour chaque ligne comment elle a été rapprochée. Les lignes sans correspondance sont ajoutées comme nouveaux sites. Les sites absents du fichier sont listés comme départs possibles ; ils restent tant que vous ne les cochez pas et ne confirmez pas la suppression.",
        "Chaque champ modifié figure dans l’historique du site avec ancienne et nouvelle valeur. Une somme assurée modifiée réévalue le site sur le comptage et la limite enregistrés.",
      ],
    },
    more: {
      page: "import-format",
      label: { en: "Import format", de: "Importformat", fr: "Format d’import" },
    },
  },
  {
    id: "compare",
    title: { en: "Compare two states", de: "Zwei Stände vergleichen", fr: "Comparer deux états" },
    body: {
      en: [
        "“Compare” under “More actions” compares the active portfolio site by site with a saved snapshot or with another portfolio, for example last year’s. Use “Save snapshot” before you change parameters or boundaries, then open the comparison again.",
        "Sites are matched by ID, then by name. Per site you see the change in vehicles, EAL, hail zone, exposure, sum insured, maximum indemnity, deductible and the exposure of its accumulation; the totals show before and after. The comparison exports to Excel.",
      ],
      de: [
        "„Vergleichen“ unter „Weitere Aktionen“ vergleicht das aktive Portfolio je Standort mit einem gespeicherten Stand oder einem anderen Portfolio, etwa dem des Vorjahres. Nimm „Stand speichern“, bevor du Parameter oder Grenzen änderst, und öffne den Vergleich danach erneut.",
        "Standorte werden über die ID zugeordnet, sonst über den Namen. Je Standort siehst du die Änderung von Fahrzeugen, EAL, Hagelzone, Exposure, Versicherungssumme, Höchstentschädigung, Selbstbehalt und der Exposure seiner Kumulation; die Summen zeigen vorher und nachher. Der Vergleich lässt sich als Excel exportieren.",
      ],
      fr: [
        "« Comparer » sous « Plus d’actions » compare le portefeuille actif site par site avec un état enregistré ou un autre portefeuille, par exemple celui de l’an dernier. Utilisez « Enregistrer l’état » avant de modifier des paramètres ou des limites, puis rouvrez la comparaison.",
        "Les sites sont rapprochés par ID, sinon par nom. Pour chaque site, vous voyez la variation des véhicules, de l’EAL, de la zone de grêle, de l’exposition, de la somme assurée, de l’indemnité maximale, de la franchise et de l’exposition de son cumul ; les totaux montrent l’avant et l’après. La comparaison s’exporte vers Excel.",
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
