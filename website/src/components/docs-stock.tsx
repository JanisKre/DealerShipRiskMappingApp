import { type Section, Sections } from "@/components/docs-guide";
import type { Localized } from "@/lib/i18n";

/**
 * "Stock over time": the image series of a site. Facts follow
 * docs/stock-over-time.md and docs/imagery-sources.md; UI labels are quoted
 * as the app shows them in each language.
 */
const STOCK: Section[] = [
  {
    id: "what-it-shows",
    title: {
      en: "What the image series shows",
      de: "Was die Bildreihe zeigt",
      fr: "Ce que montre la série d’images",
    },
    body: {
      en: [
        "A site’s vehicle count comes from one aerial image, taken on one day. The image series counts the vehicles on every archived image of the site as well, so you can see whether that day was a usual one.",
        "Open a site, go to “Image series and other images” and choose “Scan all images”. The scan runs per site, keeps running in the background, can be stopped and next time counts only what is missing. An image takes a few seconds, longer when its tiles are not stored yet. The scan needs the detection model.",
        "Nothing on this page changes the risk figures unless it says so: the hail EAL keeps the site’s own count.",
      ],
      de: [
        "Die Fahrzeugzahl eines Standorts stammt aus einem Luftbild von einem einzigen Tag. Die Bildreihe zählt die Fahrzeuge zusätzlich auf jedem archivierten Bild des Standorts. So siehst du, ob dieser Tag ein gewöhnlicher war.",
        "Öffne einen Standort, gehe zu „Bildreihe und weitere Bilder“ und wähle „Alle Bilder scannen“. Der Scan läuft je Standort, arbeitet im Hintergrund weiter, lässt sich anhalten und zählt beim nächsten Mal nur, was fehlt. Ein Bild dauert einige Sekunden, länger, wenn seine Kacheln noch nicht gespeichert sind. Der Scan braucht das Erkennungsmodell.",
        "Nichts auf dieser Seite ändert die Risikozahlen, außer es steht ausdrücklich dabei: Die Hagel-EAL behält die eigene Zählung des Standorts.",
      ],
      fr: [
        "Le nombre de véhicules d’un site provient d’une seule image aérienne, prise un seul jour. La série d’images compte aussi les véhicules sur chaque image archivée du site : vous voyez ainsi si ce jour était un jour ordinaire.",
        "Ouvrez un site, allez à « Série d’images et autres images » et choisissez « Analyser toutes les images ». L’analyse se fait site par site, continue en arrière-plan, peut être arrêtée et ne compte la fois suivante que ce qui manque. Une image prend quelques secondes, davantage si ses tuiles ne sont pas encore stockées. L’analyse nécessite le modèle de détection.",
        "Rien sur cette page ne modifie les chiffres de risque, sauf mention contraire : l’EAL grêle garde le comptage propre au site.",
      ],
    },
  },
  {
    id: "which-images",
    title: {
      en: "Which images are scanned",
      de: "Welche Bilder gescannt werden",
      fr: "Quelles images sont analysées",
    },
    body: {
      en: [
        "Esri World Imagery Wayback, Esri’s archive of earlier versions of its image map. Several versions often show the same picture; it is counted once, on the sharpest copy.",
        "In North Rhine-Westphalia and Bavaria the scan also counts the state’s own archived survey flights from 2000 on: NRW up to 2024 at 10 to 31 cm per pixel, Bavaria from 2003 to 2025 at 40 cm until 2005 and 20 cm since. Where Esri carries a copy of such a flight, the copy is shown but counted once, on the state’s image. Black-and-white flights are left out.",
        "At most German sites the archive holds a handful of different images, one to several years apart.",
      ],
      de: [
        "Esri World Imagery Wayback, das Archiv früherer Fassungen der Esri-Bildkarte. Mehrere Fassungen zeigen oft dasselbe Bild; gezählt wird es einmal, auf der schärfsten Kopie.",
        "In Nordrhein-Westfalen und Bayern zählt der Scan auch die archivierten Bildflüge des Landes ab 2000: NRW bis 2024 mit 10 bis 31 cm pro Pixel, Bayern von 2003 bis 2025 mit 40 cm bis 2005 und 20 cm danach. Führt Esri eine Kopie eines solchen Flugs, wird sie angezeigt, aber nur einmal gezählt, auf dem Bild des Landes. Schwarz-Weiß-Flüge bleiben außen vor.",
        "An den meisten deutschen Standorten enthält das Archiv eine Handvoll verschiedener Bilder im Abstand von einem bis mehreren Jahren.",
      ],
      fr: [
        "Esri World Imagery Wayback, l’archive des versions antérieures de la carte d’images d’Esri. Plusieurs versions montrent souvent la même image ; elle est comptée une fois, sur la copie la plus nette.",
        "En Rhénanie-du-Nord-Westphalie et en Bavière, l’analyse compte aussi les vols archivés du Land à partir de 2000 : NRW jusqu’en 2024 avec 10 à 31 cm par pixel, Bavière de 2003 à 2025 avec 40 cm jusqu’en 2005 et 20 cm ensuite. Si Esri possède une copie d’un tel vol, elle est affichée mais comptée une seule fois, sur l’image du Land. Les vols en noir et blanc sont écartés.",
        "Pour la plupart des sites allemands, l’archive contient une poignée d’images différentes, espacées d’une à plusieurs années.",
      ],
    },
    more: {
      page: "imagery",
      label: { en: "Aerial imagery", de: "Luftbilder", fr: "Imagerie aérienne" },
    },
  },
  {
    id: "figures",
    title: {
      en: "Reading the chart and the figures",
      de: "Diagramm und Kennzahlen lesen",
      fr: "Lire le graphique et les chiffres",
    },
    body: {
      en: [
        "The chart has one bar per year, up to the highest comparable count of that year. A year with only less sharp images gets a pale bar, a year without an image stays empty. A click on a bar selects its image, and “Show this image on the map” opens it there with the vehicles counted on it. The full list is folded under “All images”. Only comparable images enter the figures: 25 cm per pixel or finer, with a date, every tile loaded and roofs masked.",
      ],
      de: [
        "Das Diagramm zeigt einen Balken je Jahr, bis zur höchsten vergleichbaren Zählung des Jahres. Ein Jahr mit nur weniger scharfen Bildern bekommt einen blassen Balken, ein Jahr ohne Bild bleibt leer. Ein Klick auf einen Balken wählt sein Bild, und „Dieses Bild auf der Karte zeigen“ öffnet es dort mit den darauf gezählten Fahrzeugen. Die vollständige Liste liegt eingeklappt unter „Alle Bilder“. In die Kennzahlen gehen nur vergleichbare Bilder ein: 25 cm pro Pixel oder feiner, mit Datum, alle Kacheln geladen und Dächer maskiert.",
      ],
      fr: [
        "Le graphique montre une barre par année, jusqu’au comptage comparable le plus élevé de l’année. Une année qui n’a que des images moins nettes reçoit une barre pâle, une année sans image reste vide. Un clic sur une barre sélectionne son image, et « Afficher cette image sur la carte » l’y ouvre avec les véhicules qui y ont été comptés. La liste complète est repliée sous « Toutes les images ». Seules les images comparables entrent dans les chiffres : 25 cm par pixel ou mieux, datées, toutes les tuiles chargées et les toits masqués.",
      ],
    },
    list: {
      en: [
        "“comparable”: enters the figures and the year’s bar.",
        "“coarse”: up to about 30 cm, or without a roof mask. Listed, but not in the figures.",
        "“shown only”: coarser still, undated, incomplete, a duplicate, or excluded by you.",
      ],
      de: [
        "„vergleichbar“: geht in die Kennzahlen und den Balken des Jahres ein.",
        "„grob“: bis etwa 30 cm oder ohne Dachmaske. Wird aufgeführt, zählt aber nicht in den Kennzahlen.",
        "„nur Anzeige“: noch gröber, ohne Datum, unvollständig, eine Dublette oder von dir ausgeschlossen.",
      ],
      fr: [
        "« comparable » : entre dans les chiffres et la barre de l’année.",
        "« grossière » : jusqu’à environ 30 cm, ou sans masque des toits. Listée, mais hors des chiffres.",
        "« affichage seul » : encore plus grossière, non datée, incomplète, un doublon ou exclue par vous.",
      ],
    },
    after: {
      en: [
        "“Typical stock” is the median of the comparable images. “Highest count” is the highest of them, marked as confirmed when a second image comes within 20 %, otherwise as a single observation. It is the highest of the images that exist, not the fullest the lot has ever been. A few images easily miss the busiest days: with three, that happens in about 73 % of cases, if “busiest” means the fullest tenth of all days. “Development” compares the highest count of the first year with that of the last year; within 10 % it reads “Steady”. It is a comparison of two years, not a fitted trend, and needs at least three comparable images from two years.",
        "Each count has a range, from a cautious count to a generous one. The true number can still lie outside it. Method: the cautious count uses a stricter detection threshold (+0.10) and a slightly smaller outline, the generous one a looser threshold (−0.10) and a slightly larger outline. The outline moves by the stated positional accuracy of the image, or 3 m.",
        "“Evidence” says how many days were seen, not how good the detector is: “not enough” with fewer than three comparable images, “supported” with eight or more over at least five years, otherwise “indicative”.",
      ],
      de: [
        "„Typischer Bestand“ ist der Median der vergleichbaren Bilder. „Höchste Zählung“ ist die höchste unter ihnen und gilt als bestätigt, wenn ein zweites Bild höchstens 20 % darunter liegt, sonst als Einzelbeobachtung. Sie ist das Maximum der vorhandenen Bilder, nicht der vollste Tag, den das Gelände je hatte. Wenige Bilder verpassen die vollsten Tage leicht: Bei drei Bildern geschieht das in rund 73 % der Fälle, wenn man das vollste Zehntel aller Tage meint. „Entwicklung“ vergleicht die höchste Zählung des ersten Jahres mit der des letzten; innerhalb von 10 % steht dort „Gleichbleibend“. Das ist ein Vergleich zweier Jahre, kein berechneter Trend, und braucht mindestens drei vergleichbare Bilder aus zwei Jahren.",
        "Jede Zählung hat eine Spanne, von vorsichtig bis großzügig gezählt. Die wahre Zahl kann trotzdem außerhalb liegen. Methode: Vorsichtig heißt strengere Erkennungsschwelle (+0,10) und etwas kleinere Grenze, großzügig heißt lockerere Schwelle (−0,10) und etwas größere Grenze. Die Grenze verschiebt sich um die angegebene Lagegenauigkeit des Bildes, sonst um 3 m.",
        "„Belastbarkeit“ sagt, wie viele Tage gesehen wurden, nicht wie gut die Erkennung ist: „nicht ausreichend“ bei weniger als drei vergleichbaren Bildern, „belastbar“ ab acht Bildern über mindestens fünf Jahre, sonst „Hinweis“.",
      ],
      fr: [
        "Le « Stock typique » est la médiane des images comparables. Le « Comptage le plus élevé » est le plus haut d’entre elles ; il est confirmé lorsqu’une deuxième image s’en approche à 20 % près, sinon c’est une observation unique. C’est le maximum des images existantes, pas le jour le plus chargé que le terrain ait connu. Quelques images manquent facilement les jours les plus chargés : avec trois, cela arrive dans environ 73 % des cas, si l’on entend par là le dixième de jours le plus plein. L’« Évolution » compare le comptage le plus élevé de la première année à celui de la dernière ; à moins de 10 % d’écart, elle indique « Stable ». C’est une comparaison de deux années, pas une tendance ajustée, et elle demande au moins trois images comparables sur deux années.",
        "Chaque comptage a une plage, d’un comptage prudent à un comptage large. Le nombre réel peut tout de même se trouver en dehors. Méthode : le comptage prudent utilise un seuil de détection plus strict (+0,10) et un contour un peu plus petit, le comptage large un seuil plus souple (−0,10) et un contour un peu plus grand. Le contour se décale de la précision de position indiquée pour l’image, sinon de 3 m.",
        "La « Fiabilité » indique combien de jours ont été vus, pas la qualité du détecteur : « insuffisante » avec moins de trois images comparables, « étayée » à partir de huit images sur au moins cinq ans, sinon « indicative ».",
      ],
    },
  },
  {
    id: "review",
    title: {
      en: "Checking single images",
      de: "Einzelne Bilder prüfen",
      fr: "Vérifier des images isolées",
    },
    body: {
      en: [
        "Each counted image can be excluded with a reason (not the lot, vehicles hidden by clouds, shadow or snow, building site, detector miscounted, other), given a count by hand, or a note. A hand count replaces the detector’s count. Your reviews are kept when the image is counted again.",
        "If the lot was smaller or larger in earlier years, “Earlier outlines” keeps an older outline for the images before a date you choose. Only the image series uses it; the risk keeps today’s outline.",
        "The detection threshold slider recounts table, chart and figures at once. It is a view: risk figures keep the standard threshold.",
      ],
      de: [
        "Jedes gezählte Bild lässt sich mit einem Grund ausschließen (nicht das Gelände, Fahrzeuge verdeckt durch Wolken, Schatten oder Schnee, Baustelle, Erkennung hat sich verzählt, sonstiger Grund), von Hand zählen oder mit einer Notiz versehen. Eine Handzählung ersetzt die Zählung der Erkennung. Deine Prüfungen bleiben erhalten, wenn das Bild neu gezählt wird.",
        "War das Gelände früher kleiner oder größer, hält „Frühere Grenzen“ eine ältere Grenze für die Bilder vor einem Datum deiner Wahl fest. Nur die Bildreihe nutzt sie; das Risiko behält die heutige Grenze.",
        "Der Regler für die Erkennungsschwelle zählt Tabelle, Diagramm und Kennzahlen sofort neu. Er ist eine Ansicht: Die Risikozahlen behalten die Standardschwelle.",
      ],
      fr: [
        "Chaque image comptée peut être exclue avec un motif (pas le terrain, véhicules masqués par des nuages, de l’ombre ou de la neige, chantier, erreur du détecteur, autre), comptée à la main ou annotée. Un comptage manuel remplace celui du détecteur. Vos vérifications sont conservées lorsque l’image est recomptée.",
        "Si le terrain était plus petit ou plus grand autrefois, « Contours antérieurs » conserve un contour plus ancien pour les images antérieures à une date de votre choix. Seule la série d’images l’utilise ; le risque garde le contour actuel.",
        "Le curseur du seuil de détection recompte aussitôt le tableau, le graphique et les chiffres. C’est une vue : les chiffres de risque gardent le seuil standard.",
      ],
    },
  },
  {
    id: "on-the-map",
    title: { en: "On the map", de: "Auf der Karte", fr: "Sur la carte" },
    body: {
      en: [
        "With a site selected, the layer panel lists every archived image with its stored count. “Older image” and “Newer image” step through them, and the vehicles stored for that image are drawn at once, without a new detection. “Count this image” adds an image that was not counted yet; “Compare with the older image” switches between two images every second.",
        "The layer “Used area (image series)” shades 5 m cells by how often a vehicle stood there on the survey flights. It needs at least three comparable aerial surveys and is a plausibility check, not a capacity.",
        "“Check threshold” shows which vehicles of the image on screen would count at another detection threshold. Nothing is saved.",
        "One action here does change the risk: “Recount vehicles” makes an archived Esri image the basis of the site’s count and of its hail EAL. It asks for confirmation and can be undone.",
      ],
      de: [
        "Ist ein Standort ausgewählt, listet das Ebenen-Panel jedes archivierte Bild mit seiner gespeicherten Zählung. „Älteres Bild“ und „Neueres Bild“ blättern durch die Reihe, und die zum Bild gespeicherten Fahrzeuge erscheinen sofort, ohne neue Erkennung. „Dieses Bild zählen“ ergänzt ein noch nicht gezähltes Bild; „Mit dem älteren Bild vergleichen“ wechselt im Sekundentakt zwischen zwei Bildern.",
        "Die Ebene „Genutzte Fläche (Bildreihe)“ färbt 5-m-Zellen danach, wie oft dort auf den Bildflügen ein Fahrzeug stand. Sie braucht mindestens drei vergleichbare Bildflüge und ist eine Plausibilitätsprüfung, keine Kapazität.",
        "„Erkennungsschwelle prüfen“ zeigt, welche Fahrzeuge des sichtbaren Bildes bei einer anderen Erkennungsschwelle zählen würden. Gespeichert wird nichts.",
        "Eine Aktion hier ändert das Risiko: „Fahrzeuge neu zählen“ macht ein archiviertes Esri-Bild zur Grundlage der Zählung des Standorts und damit seiner Hagel-EAL. Sie fragt nach und lässt sich rückgängig machen.",
      ],
      fr: [
        "Lorsqu’un site est sélectionné, le panneau « Couches » liste chaque image archivée avec son comptage enregistré. « Image plus ancienne » et « Image plus récente » font défiler la série, et les véhicules enregistrés pour l’image s’affichent aussitôt, sans nouvelle détection. « Compter cette image » ajoute une image pas encore comptée ; « Comparer avec l'image plus ancienne » alterne entre deux images chaque seconde.",
        "La couche « Surface utilisée (série d’images) » colore des cellules de 5 m selon la fréquence à laquelle un véhicule s’y trouvait lors des vols. Il faut au moins trois vols comparables ; c’est un contrôle de plausibilité, pas une capacité.",
        "« Vérifier le seuil » montre quels véhicules de l’image affichée compteraient avec un autre seuil de détection. Rien n’est enregistré.",
        "Une action modifie ici le risque : « Recompter les véhicules » fait d’une image Esri archivée la base du comptage du site et donc de son EAL grêle. Elle demande confirmation et peut être annulée.",
      ],
    },
  },
  {
    id: "dashboard-and-report",
    title: {
      en: "Dashboard and site report",
      de: "Dashboard und Standortbericht",
      fr: "Tableau de bord et rapport de site",
    },
    body: {
      en: [
        "The dashboard tile “Stock over time” shows per period how full the scanned lots were against their own usual stock (100 % = usual). “Stock on archived images” ranks scanned sites by how far the highest count lies above the vehicles of the hail EAL or above those the sum insured stands for. “Vehicle detection against hand counts” compares the detector with your hand counts per kind of image; its bar is 12 sites, at most ±10 % bias and 80 % of images within 20 %.",
        "The site report (PDF) lists the counted state flights with their license attribution. Counts from Esri’s archive stay in the app while Esri’s terms of use for derived counts are unsettled; the report says how many were left out.",
      ],
      de: [
        "Die Dashboard-Kachel „Bestand über die Zeit“ zeigt je Zeitraum, wie voll die gescannten Gelände im Vergleich zu ihrem eigenen üblichen Bestand waren (100 % = üblich). „Bestand auf Archivbildern“ reiht gescannte Standorte danach, wie weit die höchste Zählung über den Fahrzeugen der Hagel-EAL oder über denen liegt, für die die Versicherungssumme steht. „Fahrzeugerkennung gegenüber Handzählung“ vergleicht die Erkennung je Bildart mit deinen Handzählungen; die Messlatte sind 12 Standorte, höchstens ±10 % Abweichung im Mittel und 80 % der Bilder innerhalb von 20 %.",
        "Der Standortbericht (PDF) führt die gezählten Landesbildflüge mit ihrem Lizenzhinweis auf. Zählungen aus dem Esri-Archiv bleiben in der App, solange Esris Nutzungsbedingungen für abgeleitete Zählungen ungeklärt sind; der Bericht nennt, wie viele ausgelassen wurden.",
      ],
      fr: [
        "La tuile « Stock dans le temps » du tableau de bord montre par période à quel point les terrains analysés étaient remplis par rapport à leur propre stock habituel (100 % = habituel). « Stock sur images d’archive » classe les sites analysés selon l’écart entre le comptage le plus élevé et les véhicules de l’EAL grêle ou ceux que représente la somme assurée. « Détection des véhicules face au comptage à la main » compare le détecteur à vos comptages manuels par type d’image ; son seuil est de 12 sites, un biais d’au plus ±10 % et 80 % des images à moins de 20 %.",
        "Le rapport de site (PDF) liste les vols des Länder comptés, avec leur mention de licence. Les comptages issus de l’archive d’Esri restent dans l’application tant que les conditions d’Esri pour les comptages dérivés ne sont pas clarifiées ; le rapport indique combien ont été écartés.",
      ],
    },
  },
  {
    id: "risk",
    title: {
      en: "What it changes in the risk",
      de: "Was sich am Risiko ändert",
      fr: "Ce que cela change pour le risque",
    },
    body: {
      en: [
        "Nothing by itself. The hail EAL, the exposure and every portfolio sum keep the site’s own count.",
        "The stock range shown with the EAL (lowest, median, highest) comes from the eight newest dated Esri images at 25 cm or finer, counted in today’s outline at the standard threshold. State archive flights and your image reviews are not part of it.",
        "One side effect: once a series is scanned, the next analysis of the site also uses the counted images to find the lot boundary.",
      ],
      de: [
        "Von selbst nichts. Hagel-EAL, Exposure und alle Portfoliosummen behalten die eigene Zählung des Standorts.",
        "Die Bestandsspanne an der EAL (niedrigste, mittlere, höchste Zählung) stammt aus den acht neuesten datierten Esri-Bildern mit 25 cm oder feiner, gezählt in der heutigen Grenze mit der Standardschwelle. Landesbildflüge aus dem Archiv und deine Bildprüfungen gehen nicht ein.",
        "Ein Nebeneffekt: Ist eine Reihe gescannt, nutzt die nächste Analyse des Standorts die gezählten Bilder auch für die Grundstücksgrenze.",
      ],
      fr: [
        "Rien en soi. L’EAL grêle, l’exposition et toutes les sommes du portefeuille gardent le comptage propre au site.",
        "La plage de stock affichée avec l’EAL (comptage le plus bas, médian, le plus élevé) provient des huit images Esri datées les plus récentes à 25 cm ou mieux, comptées dans le contour actuel avec le seuil standard. Les vols archivés des Länder et vos vérifications d’images n’y entrent pas.",
        "Un effet secondaire : une fois la série analysée, la prochaine analyse du site utilise aussi les images comptées pour trouver la limite du terrain.",
      ],
    },
    more: {
      page: "boundaries",
      label: { en: "Lot boundaries", de: "Grundstücksgrenzen", fr: "Limites de terrain" },
    },
  },
  {
    id: "limitations",
    title: { en: "Limitations", de: "Grenzen", fr: "Limites" },
    body: {
      en: [
        "The series sees vehicles in the open on the days an image exists. It cannot see stock under roofs, canopies or hail nets, cannot tell stock from customer and staff cars, and says nothing about days without an image. Images are years apart and from different seasons, so differences mix real changes in stock with image quality, shadows and changes to the site.",
        "A handful of images cannot show a season or a peak, and some image dates are nominal: they give only the flight season, not the day. For the highest stock of the year, use the dealer’s own figures. If they show that the count is wrong for the contract, [correct the count](site-detail#correct-count).",
        "There is no measured accuracy yet for Esri’s archive and for satellite images; the hand-count tile exists to find out. The series is a screening estimate, not a stock audit and not an engineering, legal or insurance decision.",
      ],
      de: [
        "Die Reihe sieht Fahrzeuge im Freien an den Tagen, von denen es ein Bild gibt. Bestand unter Dächern, Vordächern oder Hagelnetzen sieht sie nicht, Lagerfahrzeuge kann sie nicht von Kunden- und Mitarbeiterautos unterscheiden, und über Tage ohne Bild sagt sie nichts. Die Bilder liegen Jahre auseinander und stammen aus verschiedenen Jahreszeiten; Unterschiede mischen deshalb echte Bestandsänderungen mit Bildqualität, Schatten und Veränderungen am Gelände.",
        "Eine Handvoll Bilder zeigt weder eine Saison noch eine Spitze, und manche Bilddaten sind nur nominell: Sie nennen nur die Flugsaison, nicht den Tag. Für den höchsten Bestand des Jahres nimm die Angaben des Händlers. Zeigen sie, dass die Zählung für den Vertrag nicht passt, [korrigiere die Zahl](site-detail#correct-count).",
        "Für das Esri-Archiv und für Satellitenbilder gibt es noch keine gemessene Genauigkeit; dafür ist die Kachel mit den Handzählungen da. Die Reihe ist eine Screening-Schätzung, keine Bestandsprüfung und keine technische, rechtliche oder versicherungstechnische Entscheidung.",
      ],
      fr: [
        "La série voit les véhicules en plein air les jours où une image existe. Elle ne voit pas le stock sous des toits, des auvents ou des filets anti-grêle, ne distingue pas le stock des voitures de clients et du personnel, et ne dit rien des jours sans image. Les images sont espacées de plusieurs années et prises en des saisons différentes : les écarts mêlent donc variations réelles du stock, qualité d’image, ombres et changements du site.",
        "Une poignée d’images ne montre ni une saison ni un pic, et certaines dates sont nominales : elles n’indiquent que la saison de vol, pas le jour. Pour le stock le plus élevé de l’année, utilisez les chiffres du concessionnaire. S’ils montrent que le comptage ne convient pas au contrat, [corrigez le nombre](site-detail#correct-count).",
        "Il n’existe pas encore de précision mesurée pour l’archive d’Esri ni pour les images satellite ; la tuile des comptages manuels sert à l’établir. La série est une estimation de screening, pas un audit de stock ni une décision technique, juridique ou d’assurance.",
      ],
    },
  },
];

export const STOCK_PAGE: Localized<React.ReactNode> = {
  en: <Sections sections={STOCK} lang="en" />,
  de: <Sections sections={STOCK} lang="de" />,
  fr: <Sections sections={STOCK} lang="fr" />,
};
