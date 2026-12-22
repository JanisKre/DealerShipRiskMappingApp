import { type Section, sectionsPage } from "@/components/docs-guide";

/**
 * The map page: the window, the location list, markers, legend, layers,
 * search and shortcuts. Labels are quoted as the app shows them.
 */

const SECTIONS: Section[] = [
  {
    id: "window",
    title: { en: "The window at a glance", de: "Das Fenster im Überblick", fr: "La fenêtre en un coup d’œil" },
    body: {
      en: [
        "The app opens on the map. The list on the left holds the sites of the open portfolio, the map shows where they are, and two cards on the right-hand side control what the map shows.",
        "Site names and contract data in all pictures on this page are made up. The aerial images are real.",
      ],
      de: [
        "Die App startet mit der Karte. Links steht die Liste der Standorte im geöffneten Portfolio, die Karte zeigt ihre Lage, und zwei Karten-Bedienfelder steuern, was zu sehen ist.",
        "Standortnamen und Vertragsdaten in allen Bildern dieser Seite sind erfunden. Die Luftbilder sind echt.",
      ],
      fr: [
        "L’application s’ouvre sur la carte. À gauche se trouve la liste des sites du portefeuille ouvert, la carte montre où ils se situent, et deux panneaux règlent ce qui est affiché.",
        "Les noms de sites et les données de contrat de toutes les images de cette page sont inventés. Les images aériennes sont réelles.",
      ],
    },
    figure: {
      shot: "window-overview",
      caption: {
        en: "The map page with a sample portfolio. Base map: basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0.",
        de: "Die Kartenseite mit einem Beispielportfolio. Basiskarte: basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0.",
        fr: "La page Carte avec un portefeuille d’exemple. Fond de carte : basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0.",
      },
      legend: {
        en: [
          "Menu: Map, Dashboard, Parameters and Settings.",
          "The open portfolio. Click it to switch, create, rename or delete portfolios.",
          "The location list with search, filters and sorting.",
          "The map. Each marker is a site, a numbered circle is a group of sites.",
          "A notice when review points are open, with a button that starts the review.",
          "“Layers”: base map, overlays, editing and hail scenarios.",
          "“Legend”: what the colors and lines mean.",
          "The command menu: search sites and functions by keyboard.",
        ],
        de: [
          "Menü: Karte, Dashboard, Parameter und Einstellungen.",
          "Das geöffnete Portfolio. Ein Klick darauf wechselt, erstellt, benennt um oder löscht Portfolios.",
          "Die Standortliste mit Suche, Filtern und Sortierung.",
          "Die Karte. Jeder Marker ist ein Standort, ein Kreis mit Zahl eine Gruppe von Standorten.",
          "Ein Hinweis, wenn Prüfpunkte offen sind, mit einem Knopf zum Start der Prüfung.",
          "„Ebenen“: Basiskarte, Einblendungen, Bearbeiten und Hagel-Szenarien.",
          "„Legende“: was Farben und Linien bedeuten.",
          "Das Befehlsmenü: Standorte und Funktionen per Tastatur suchen.",
        ],
        fr: [
          "Menu : Carte, Tableau de bord, Paramètres et Réglages.",
          "Le portefeuille ouvert. Un clic permet d’en changer, d’en créer, d’en renommer ou d’en supprimer.",
          "La liste des sites avec recherche, filtres et tri.",
          "La carte. Chaque marqueur est un site, un cercle avec un nombre est un groupe de sites.",
          "Un message quand des points restent à vérifier, avec un bouton pour commencer.",
          "« Couches » : fond de carte, éléments affichés, modification et scénarios de grêle.",
          "« Légende » : ce que signifient les couleurs et les lignes.",
          "Le menu de commandes : rechercher des sites et des fonctions au clavier.",
        ],
      },
    },
  },
  {
    id: "location-list",
    title: { en: "The location list", de: "Die Standortliste", fr: "La liste des sites" },
    body: {
      en: [
        "A click on a site selects it and moves the map there. The arrow on the right opens the site in detail.",
        "Search and filters appear from 10 sites. The list can be sorted by hail EAL, hail zone, name or by distance to the selected site. Sorting by distance is offered once a site is selected. If a filter hides matches of your search, the list says “Hidden by filters: n”.",
        "The second line of an entry shows the hail EAL, or the reason why there is none:",
      ],
      de: [
        "Ein Klick auf einen Standort wählt ihn aus und bewegt die Karte dorthin. Der Pfeil rechts öffnet den Standort im Detail.",
        "Suche und Filter erscheinen ab 10 Standorten. Sortieren kannst du nach Hagel-EAL, Hagelzone, Name oder Nähe zum gewählten Standort. „Nähe“ steht zur Wahl, sobald ein Standort ausgewählt ist. Blendet ein Filter Treffer deiner Suche aus, steht dort „Durch Filter ausgeblendet: n“.",
        "Die zweite Zeile eines Eintrags zeigt die Hagel-EAL oder den Grund, warum es keine gibt:",
      ],
      fr: [
        "Un clic sur un site le sélectionne et y déplace la carte. La flèche à droite ouvre le site en détail.",
        "La recherche et les filtres apparaissent à partir de 10 sites. Le tri se fait par EAL grêle, zone de grêle, nom ou proximité du site sélectionné. Le tri par proximité est proposé dès qu’un site est sélectionné. Si un filtre masque des résultats de votre recherche, la liste indique « Masqués par les filtres : n ».",
        "La deuxième ligne d’une entrée montre l’EAL grêle, ou la raison de son absence :",
      ],
    },
    figure: {
      shot: "location-list",
      caption: {
        en: "Two entries of the location list.",
        de: "Zwei Einträge der Standortliste.",
        fr: "Deux entrées de la liste des sites.",
      },
      legend: {
        en: [
          "Name of the site.",
          "Hail zone, 1 (low) to 6 (very high), in the color of its marker.",
          "Expected hail loss per year, gross.",
          "The dealer group from the import.",
          "“Existing business”. The badge appears only if the portfolio holds both types. New business has a plus on the map.",
          "Opens the site in detail.",
        ],
        de: [
          "Name des Standorts.",
          "Hagelzone, 1 (niedrig) bis 6 (sehr hoch), in der Farbe des Markers.",
          "Erwarteter Hagelschaden pro Jahr, brutto.",
          "Die Händlergruppe aus dem Import.",
          "„Bestandsgeschäft“. Das Kennzeichen erscheint nur, wenn das Portfolio beide Arten enthält. Neugeschäft hat auf der Karte ein Plus.",
          "Öffnet den Standort im Detail.",
        ],
        fr: [
          "Nom du site.",
          "Zone de grêle, de 1 (faible) à 6 (très élevée), dans la couleur du marqueur.",
          "Sinistre grêle annuel attendu, brut.",
          "Le groupe de concessions issu de l’import.",
          "« Portefeuille existant ». L’étiquette n’apparaît que si le portefeuille contient les deux types. Une affaire nouvelle porte un plus sur la carte.",
          "Ouvre le site en détail.",
        ],
      },
    },
    table: {
      head: {
        en: ["In the list", "Meaning"],
        de: ["In der Liste", "Bedeutung"],
        fr: ["Dans la liste", "Signification"],
      },
      rows: {
        en: [
          ["“Not analyzed yet · queued”", "An analysis is running and will get to this site."],
          ["“Analyzing…”", "The site is being calculated now. The notice on the map shows how many are done and, after a few sites, the time left."],
          ["“Analysis running – sorting paused”", "New results do not move the rows until the run is over."],
          ["“no EAL · not counted”", "No vehicle count exists. The exposure is the declared sum insured, or an estimate from the area."],
          ["“no EAL · image unavailable”", "No aerial image could be loaded, so nothing was counted. This is not a count of 0. Reanalyze the site."],
          ["“no EAL · 0 vehicles”", "An image was searched and no vehicle was found inside the boundary."],
          ["“Estimated boundary (circle)”", "No lot was found; a circle stands in for it. Check it first."],
          ["“same group”", "Belongs to the same dealer group as the selected site."],
          ["“x km · in radius”", "Lies within the accumulation radius of the selected site. This badge covers every site, also new business."],
        ],
        de: [
          ["„Noch nicht analysiert · in der Warteschlange“", "Eine Analyse läuft und kommt noch zu diesem Standort."],
          ["„Wird analysiert…“", "Der Standort wird gerade berechnet. Der Hinweis auf der Karte zeigt, wie viele fertig sind, und nach einigen Standorten die Restzeit."],
          ["„Analyse läuft – Sortierung pausiert“", "Neue Ergebnisse verschieben die Zeilen erst nach dem Lauf."],
          ["„keine EAL · nicht gezählt“", "Es gibt keine Fahrzeugzahl. Das Exposure ist die gemeldete Versicherungssumme oder eine Schätzung aus der Fläche."],
          ["„keine EAL · Luftbild fehlt“", "Kein Luftbild ließ sich laden, also wurde nichts gezählt. Das ist keine Zählung von 0. Analysiere den Standort neu."],
          ["„keine EAL · 0 Fahrzeuge“", "Ein Bild wurde ausgewertet, und innerhalb der Grenze fand sich kein Fahrzeug."],
          ["„Geschätzte Grenze (Kreis)“", "Es wurde kein Gelände gefunden; ein Kreis steht dafür. Prüfe ihn zuerst."],
          ["„gleiche Gruppe“", "Gehört zur selben Händlergruppe wie der gewählte Standort."],
          ["„x km · im Radius“", "Liegt im Kumulationsradius des gewählten Standorts. Das Kennzeichen gilt für jeden Standort, auch für Neugeschäft."],
        ],
        fr: [
          ["« Pas encore analysé · en file d’attente »", "Une analyse est en cours et arrivera à ce site."],
          ["« Analyse en cours… »", "Le site est en cours de calcul. L’avis sur la carte indique combien sont terminés et, après quelques sites, le temps restant."],
          ["« Analyse en cours – tri suspendu »", "Les nouveaux résultats ne déplacent les lignes qu’après la fin."],
          ["« pas d’EAL · non compté »", "Il n’y a pas de nombre de véhicules. L’exposition est la somme assurée déclarée ou une estimation d’après la surface."],
          ["« pas d’EAL · image absente »", "Aucune image aérienne n’a pu être chargée, rien n’a donc été compté. Ce n’est pas un comptage de 0. Réanalysez le site."],
          ["« pas d’EAL · 0 véhicule »", "Une image a été examinée et aucun véhicule n’a été trouvé dans la limite."],
          ["« Limite estimée (cercle) »", "Aucun terrain n’a été trouvé ; un cercle le remplace. Vérifiez-le en premier."],
          ["« même groupe »", "Appartient au même groupe de concessions que le site sélectionné."],
          ["« x km · dans le rayon »", "Se trouve dans le rayon de cumul du site sélectionné. L’étiquette vaut pour tout site, affaires nouvelles comprises."],
        ],
      },
    },
    more: { page: "site-detail", label: { en: "A site in detail", de: "Ein Standort im Detail", fr: "Un site en détail" } },
  },
  {
    id: "markers",
    title: { en: "Markers on the map", de: "Marker auf der Karte", fr: "Marqueurs sur la carte" },
    figure: {
      shot: "map-markers",
      caption: {
        en: "Markers around Munich, with one site selected. Base map: basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0.",
        de: "Marker um München, ein Standort ist ausgewählt. Basiskarte: basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0.",
        fr: "Marqueurs autour de Munich, un site est sélectionné. Fond de carte : basemap.de, © GeoBasis-DE / BKG (2026) CC BY 4.0.",
      },
      legend: {
        en: [
          "The selected site has a blue ring.",
          "A plus: new business.",
          "Two sites close together.",
          "How many insured neighbors the selected site has within the accumulation radius. New business does not count here.",
          "Distance to the selected site; “in radius” means within the accumulation radius.",
        ],
        de: [
          "Der ausgewählte Standort hat einen blauen Ring.",
          "Ein Plus: Neugeschäft.",
          "Zwei Standorte dicht beieinander.",
          "Wie viele versicherte Nachbarn der ausgewählte Standort im Kumulationsradius hat. Neugeschäft zählt hier nicht mit.",
          "Entfernung zum ausgewählten Standort; „im Radius“ heißt innerhalb des Kumulationsradius.",
        ],
        fr: [
          "Le site sélectionné porte un anneau bleu.",
          "Un plus : affaire nouvelle.",
          "Deux sites proches.",
          "Le nombre de voisins assurés du site sélectionné dans le rayon de cumul. Les affaires nouvelles ne comptent pas ici.",
          "Distance au site sélectionné ; « dans le rayon » signifie à l’intérieur du rayon de cumul.",
        ],
      },
    },
    body: {
      en: [
        "The color and the text Z1 to Z6 give the hail zone, not the hail EAL. A large lot in zone 2 can have a higher EAL than a small one in zone 5.",
      ],
      de: [
        "Farbe und Text Z1 bis Z6 geben die Hagelzone an, nicht die Hagel-EAL. Ein großes Gelände in Zone 2 kann eine höhere EAL haben als ein kleines in Zone 5.",
      ],
      fr: [
        "La couleur et le texte Z1 à Z6 indiquent la zone de grêle, pas l’EAL grêle. Un grand terrain en zone 2 peut avoir une EAL plus élevée qu’un petit en zone 5.",
      ],
    },
    list: {
      en: [
        "Green 1, light green 2, yellow 3, orange 4, red 5, dark red 6. Gray: not analyzed yet.",
        "A plus on the marker: new business.",
        "A circle with a number: several sites close together. The ring has the color of the highest zone among them. Click to zoom in. This grouping only tidies the map; it is not an accumulation.",
        "Right-click on a marker: open the details, reanalyze or delete the site.",
      ],
      de: [
        "Grün 1, Hellgrün 2, Gelb 3, Orange 4, Rot 5, Dunkelrot 6. Grau: noch nicht analysiert.",
        "Ein Plus am Marker: Neugeschäft.",
        "Ein Kreis mit Zahl: mehrere Standorte dicht beieinander. Der Ring hat die Farbe der höchsten Zone darunter. Ein Klick zoomt hinein. Diese Gruppierung räumt nur die Karte auf und ist keine Kumulation.",
        "Rechtsklick auf einen Marker: Details öffnen, neu analysieren oder den Standort löschen.",
      ],
      fr: [
        "Vert 1, vert clair 2, jaune 3, orange 4, rouge 5, rouge foncé 6. Gris : pas encore analysé.",
        "Un plus sur le marqueur : affaire nouvelle.",
        "Un cercle avec un nombre : plusieurs sites proches. L’anneau a la couleur de la zone la plus élevée. Un clic zoome. Ce regroupement sert seulement à la lisibilité ; ce n’est pas un cumul.",
        "Clic droit sur un marqueur : ouvrir les détails, réanalyser ou supprimer le site.",
      ],
    },
  },
  {
    id: "legend",
    title: { en: "Legend", de: "Legende", fr: "Légende" },
    body: {
      en: [
        "The legend lists everything the map can draw. Gray entries are not on the map in the current view.",
        "The line color of a lot boundary tells where it comes from. Blue is the official cadastre, cyan OpenStreetMap, orange an outline around the detected vehicles, dashed amber an estimated circle, green an outline adjusted by hand. An estimated circle is a stand-in, not a lot: check it first.",
        "At the bottom you find the capture date and source of the image at the center of the map. It can differ from the image the vehicles were counted on: the boxes then look faint, and the site names the date of the count. “date unknown” means the source gives none. If the count rests on such an image, it is valid for an unknown day, and the app cannot warn you that the image is old. Compare the [image series](stock-over-time) or ask the dealer.",
      ],
      de: [
        "Die Legende führt alles auf, was die Karte zeichnen kann. Graue Einträge sind im aktuellen Kartenausschnitt nicht vorhanden.",
        "Die Linienfarbe einer Grundstücksgrenze sagt, woher sie stammt. Blau ist das amtliche Kataster, Cyan OpenStreetMap, Orange ein Umriss um die erkannten Fahrzeuge, gestricheltes Bernstein ein geschätzter Kreis, Grün eine von Hand angepasste Grenze. Ein geschätzter Kreis ist ein Platzhalter, kein Grundstück: Prüfe ihn zuerst.",
        "Ganz unten stehen Aufnahmedatum und Quelle des Bilds in der Kartenmitte. Es kann ein anderes sein als das, auf dem gezählt wurde: Die Fahrzeugrahmen wirken dann blass, und das Datum der Zählung steht am Standort. „Datum unbekannt“ heißt, dass die Quelle keines nennt. Beruht die Zählung auf so einem Bild, gilt sie für einen unbekannten Tag, und die App kann nicht warnen, dass das Bild alt ist. Vergleiche die [Bildreihe](stock-over-time) oder frag den Händler.",
      ],
      fr: [
        "La légende énumère tout ce que la carte peut dessiner. Les entrées grises ne figurent pas dans la vue actuelle.",
        "La couleur de la ligne d’une limite indique son origine. Bleu : cadastre officiel ; cyan : OpenStreetMap ; orange : contour autour des véhicules détectés ; ambre en pointillé : cercle estimé ; vert : limite ajustée à la main. Un cercle estimé remplace une limite manquante, ce n’est pas un terrain : vérifiez-le en premier.",
        "En bas figurent la date et la source de l’image au centre de la carte. Elle peut différer de celle du comptage : les cadres paraissent alors pâles, et la date du comptage figure sur le site. « date inconnue » signifie que la source n’en donne pas. Si le comptage repose sur une telle image, il vaut pour un jour inconnu, et l’application ne peut pas signaler que l’image est ancienne. Comparez la [série d’images](stock-over-time) ou interrogez le concessionnaire.",
      ],
    },
    figure: {
      shot: "map-legend",
      caption: {
        en: "The legend over an aerial image. Image source: DOP20 Baden-Württemberg.",
        de: "Die Legende über einem Luftbild. Bildquelle: DOP20 Baden-Württemberg.",
        fr: "La légende sur une image aérienne. Source de l’image : DOP20 Baden-Württemberg.",
      },
      legend: {
        en: [
          "Hail zones 1 to 6.",
          "Business type: new business has a plus.",
          "Boundary source: where the outline of a lot comes from.",
          "Vehicles: one box per detected vehicle.",
          "Capture date and source of the image at the center of the map.",
        ],
        de: [
          "Hagelzonen 1 bis 6.",
          "Geschäftsart: Neugeschäft hat ein Plus.",
          "Grenzquelle: woher der Umriss eines Geländes stammt.",
          "Fahrzeuge: ein Rahmen je erkanntem Fahrzeug.",
          "Aufnahmedatum und Quelle des Bilds in der Kartenmitte.",
        ],
        fr: [
          "Zones de grêle 1 à 6.",
          "Type d’affaire : une affaire nouvelle porte un plus.",
          "Source de limite : d’où vient le contour d’un terrain.",
          "Véhicules : un cadre par véhicule détecté.",
          "Date et source de l’image au centre de la carte.",
        ],
      },
    },
    more: { page: "boundaries", label: { en: "Lot boundaries", de: "Grundstücksgrenzen", fr: "Limites de terrain" } },
  },
  {
    id: "layers",
    title: { en: "Layers", de: "Ebenen", fr: "Couches" },
    body: {
      en: [
        "The “Layers” card switches overlays on and off. Overlays change only the picture, never a figure. The exceptions are the tools under “Edit” and “Recount vehicles”: they change the boundary or the count.",
      ],
      de: [
        "Das Feld „Ebenen“ schaltet Einblendungen ein und aus. Einblendungen ändern nur das Bild, nie eine Zahl. Ausnahmen sind die Werkzeuge unter „Bearbeiten“ und „Fahrzeuge neu zählen“: Sie ändern die Grenze oder die Fahrzeugzahl.",
      ],
      fr: [
        "Le panneau « Couches » affiche ou masque des éléments. Ils ne changent que l’image, jamais un chiffre. Exceptions : les outils sous « Modifier » et « Recompter les véhicules », qui changent la limite ou le nombre de véhicules.",
      ],
    },
    figure: {
      shot: "map-layers",
      caption: {
        en: "The “Layers” card. Aerial image behind it: Baden-Württemberg.",
        de: "Das Feld „Ebenen“. Luftbild dahinter: Baden-Württemberg.",
        fr: "Le panneau « Couches ». Image aérienne à l’arrière-plan : Baden-Württemberg.",
      },
      legend: {
        en: [
          "The base map and, for aerial images, the year shown.",
          "What the analysis found: boundaries, vehicles, buildings, used area.",
          "Hail zones, accumulations and insured neighbors.",
          "Parcels of the official cadastre.",
          "Edit boundaries and review vehicles.",
          "Simulate a hail track or replay a real event.",
          "Save or copy the map picture.",
        ],
        de: [
          "Die Basiskarte und bei Luftbildern das gezeigte Jahr.",
          "Was die Analyse gefunden hat: Grenzen, Fahrzeuge, Gebäude, genutzte Fläche.",
          "Hagelzonen, Kumulationen und versicherte Nachbarn.",
          "Flurstücke des amtlichen Katasters.",
          "Grenzen bearbeiten und Fahrzeuge prüfen.",
          "Einen Hagelzug simulieren oder ein echtes Ereignis nachspielen.",
          "Das Kartenbild speichern oder kopieren.",
        ],
        fr: [
          "Le fond de carte et, pour les images aériennes, l’année affichée.",
          "Ce que l’analyse a trouvé : limites, véhicules, bâtiments, surface utilisée.",
          "Zones de grêle, cumuls et voisins assurés.",
          "Parcelles du cadastre officiel.",
          "Modifier les limites et vérifier les véhicules.",
          "Simuler un couloir de grêle ou rejouer un événement réel.",
          "Enregistrer ou copier l’image de la carte.",
        ],
      },
    },
    table: {
      head: {
        en: ["Layer", "What it shows"],
        de: ["Ebene", "Was sie zeigt"],
        fr: ["Couche", "Ce qu’elle montre"],
      },
      rows: {
        en: [
          ["Lot boundaries", "The outline of each site. It decides which vehicles count."],
          ["Vehicles", "The vehicles counted. Optionally colored by confidence, see [settings](settings)."],
          ["Buildings (roof mask)", "Roof areas. Detections on a roof are not counted."],
          ["Used area (image series)", "Area on which vehicles stood in several images. Needs a scanned [image series](stock-over-time)."],
          ["Hail zones (postcodes)", "The hail zone of each postcode area, from the app’s own zoning model. Not a tariff zone."],
          ["Accumulation clusters", "Sites that one hailstorm could hit together, see [hail scenarios and accumulations](hail-scenarios#accumulations)."],
          ["Insured neighbors", "Sites of existing business around the selected site, within the accumulation radius."],
          ["Parcels (ALKIS)", "Parcel lines of the cadastre, from zoom level 17, in every German state except Saarland. For orientation only."],
        ],
        de: [
          ["Grundstücksgrenzen", "Den Umriss jedes Standorts. Er entscheidet, welche Fahrzeuge zählen."],
          ["Fahrzeuge", "Die gezählten Fahrzeuge. Auf Wunsch nach Erkennungssicherheit gefärbt, siehe [Einstellungen](settings)."],
          ["Gebäude (Dachmaske)", "Dachflächen. Treffer auf einem Dach zählen nicht."],
          ["Genutzte Fläche (Bildreihe)", "Fläche, auf der in mehreren Bildern Fahrzeuge standen. Braucht eine gescannte [Bildreihe](stock-over-time)."],
          ["Hagelzonen (PLZ)", "Die Hagelzone jedes Postleitzahlgebiets aus dem eigenen Zonierungsmodell der App. Keine Tarifzone."],
          ["Kumulationen", "Standorte, die ein Hagelunwetter gemeinsam treffen könnte, siehe [Hagel-Szenarien und Kumulationen](hail-scenarios#accumulations)."],
          ["Versicherte Nachbarn", "Standorte im Bestandsgeschäft rund um den gewählten Standort, innerhalb des Kumulationsradius."],
          ["Flurstücke (ALKIS)", "Flurstückslinien des Katasters, ab Zoomstufe 17, in allen Bundesländern außer dem Saarland. Nur zur Orientierung."],
        ],
        fr: [
          ["Limites de terrain", "Le contour de chaque site. Il décide quels véhicules comptent."],
          ["Véhicules", "Les véhicules comptés. Au choix colorés selon la confiance, voir [réglages](settings)."],
          ["Bâtiments (masque des toits)", "Les toits. Une détection sur un toit n’est pas comptée."],
          ["Surface utilisée (série d’images)", "Surface sur laquelle des véhicules se trouvaient sur plusieurs images. Demande une [série d’images](stock-over-time) analysée."],
          ["Zones de grêle (codes postaux)", "La zone de grêle de chaque code postal, selon le modèle de zonage propre à l’application. Pas une zone tarifaire."],
          ["Clusters de cumul", "Sites qu’un même orage de grêle pourrait toucher, voir [scénarios de grêle et cumuls](hail-scenarios#accumulations)."],
          ["Voisins assurés", "Sites du portefeuille existant autour du site sélectionné, dans le rayon de cumul."],
          ["Parcelles cadastrales (ALKIS)", "Lignes du cadastre, à partir du niveau de zoom 17, dans tous les Länder sauf la Sarre. À titre d’orientation seulement."],
        ],
      },
    },
  },
  {
    id: "base-map",
    title: { en: "Base map and image date", de: "Basiskarte und Bildstand", fr: "Fond de carte et version de l’image" },
    body: {
      en: [
        "Four base maps are available: Aerial, Official map (basemap.de), Street and Terrain. The base map has no effect on any figure.",
        "With the aerial image, “Imagery version” lists the images available for the place. It appears from zoom level 15. Choosing an older image shows it but does not change the count.",
        "“Recount vehicles” counts the selected site on the image shown. The app asks first, and says if the image is older, coarser or undated. “Undo” in the message brings the earlier count back. A count you entered by hand stays valid.",
      ],
      de: [
        "Vier Basiskarten stehen bereit: Luftbild, Amtliche Karte (basemap.de), Straße und Gelände. Die Basiskarte wirkt sich auf keine Zahl aus.",
        "Beim Luftbild listet „Bildstand“ die Bilder auf, die es für den Ort gibt. Die Auswahl erscheint ab Zoomstufe 15. Ein älteres Bild wird nur angezeigt, die Zählung ändert sich nicht.",
        "„Fahrzeuge neu zählen“ zählt den gewählten Standort auf dem gezeigten Bild. Die App fragt vorher nach und sagt, wenn das Bild älter, gröber oder ohne Datum ist. „Rückgängig“ in der Meldung holt die vorige Zählung zurück. Eine von Hand eingetragene Zahl bleibt maßgeblich.",
      ],
      fr: [
        "Quatre fonds de carte sont proposés : Vue aérienne, Carte officielle (basemap.de), Rue et Relief. Le fond de carte n’a d’effet sur aucun chiffre.",
        "Avec l’image aérienne, « Version de l’image » énumère les images disponibles pour l’endroit. Le choix apparaît à partir du niveau de zoom 15. Une image plus ancienne est seulement affichée ; le comptage ne change pas.",
        "« Recompter les véhicules » compte le site sélectionné sur l’image affichée. L’application demande d’abord confirmation et précise si l’image est plus ancienne, plus grossière ou sans date. « Annuler » dans le message rétablit le comptage précédent. Un nombre saisi à la main reste déterminant.",
      ],
    },
    more: { page: "imagery", label: { en: "Aerial imagery", de: "Luftbilder", fr: "Imagerie aérienne" } },
  },
  {
    id: "insured-neighbors",
    title: { en: "Insured neighbors", de: "Versicherte Nachbarn", fr: "Voisins assurés" },
    body: {
      en: [
        "“n insured neighbors within r km” counts existing business only. A new inquiry next to the selected site is not insured yet and is left out.",
        "Accumulations are wider: they contain existing and new business, but no declined sites. A neighbor count of 0 therefore does not mean that the site stands alone. For the question “what happens if I write this one too”, read the accumulation.",
        "The radius is the accumulation radius from the [parameters](parameters), 10 km by default.",
      ],
      de: [
        "„n versicherte Nachbarn im r‑km‑Radius“ zählt nur Bestandsgeschäft. Eine neue Anfrage neben dem gewählten Standort ist noch nicht versichert und fehlt darin.",
        "Kumulationen sind weiter gefasst: Sie enthalten Bestands- und Neugeschäft, aber keine abgelehnten Standorte. 0 Nachbarn heißt also nicht, dass der Standort allein steht. Für die Frage „Was passiert, wenn ich den auch noch zeichne?“ lies die Kumulation.",
        "Der Radius ist der Kumulationsradius aus den [Parametern](parameters), ab Werk 10 km.",
      ],
      fr: [
        "« n voisins assurés dans un rayon de r km » ne compte que le portefeuille existant. Une nouvelle demande à côté du site sélectionné n’est pas encore assurée et n’y figure pas.",
        "Les cumuls sont plus larges : ils contiennent le portefeuille existant et les affaires nouvelles, mais pas les sites refusés. 0 voisin ne signifie donc pas que le site est isolé. Pour la question « que se passe-t-il si je souscris aussi celui-ci ? », lisez le cumul.",
        "Le rayon est le rayon de cumul des [paramètres](parameters), 10 km par défaut.",
      ],
    },
  },
  {
    id: "add-and-delete",
    title: { en: "Add or delete a site", de: "Standort hinzufügen oder löschen", fr: "Ajouter ou supprimer un site" },
    body: {
      en: [
        "To add one site, choose “+” above the list (“Add address”). Type street, house number and town and pick a suggestion. The analysis of the new site starts by itself.",
        "To delete a site, right-click its marker, or open the site and use “More actions”. This removes the analysis and the notes of the site and cannot be undone. To delete several at once, use “Select locations” in the “…” menu above the list.",
        "If you only want a site out of the totals, set its review status to “Decline” instead. It then stays in the list, see [review status](review#status).",
        "Rows of a file that could not be placed appear above the list as “n rows not on the map yet”. Choose the pencil (“Correct address”), pick the right place or type coordinates, then “Analyze”: the row moves onto the map with everything else the file said, such as sum insured and limit. “Discard row” removes it. For a site already on the map, see [correct the address or position](site-detail#relocate).",
      ],
      de: [
        "Für einen einzelnen Standort wählst du „+“ über der Liste („Adresse hinzufügen“). Gib Straße, Hausnummer und Ort ein und nimm einen Vorschlag. Die Analyse des neuen Standorts startet von selbst.",
        "Zum Löschen klickst du mit rechts auf den Marker, oder du öffnest den Standort und nimmst „Weitere Aktionen“. Das entfernt Analyse und Notizen des Standorts und lässt sich nicht rückgängig machen. Mehrere auf einmal löschst du über „Standorte auswählen“ im Menü „…“ über der Liste.",
        "Soll ein Standort nur aus den Summen heraus, setze stattdessen den Prüfstatus auf „Ablehnen“. Er bleibt dann in der Liste, siehe [Prüfstatus](review#status).",
        "Zeilen einer Datei, die sich nicht verorten ließen, stehen über der Liste als „n Zeilen noch nicht auf der Karte“. Klick auf den Stift („Adresse korrigieren“), wähle den richtigen Ort oder gib Koordinaten ein, dann „Analysieren“: Die Zeile kommt mit allen übrigen Angaben aus der Datei auf die Karte, etwa Versicherungssumme und Höchstentschädigung. „Zeile verwerfen“ entfernt sie. Für einen Standort, der schon auf der Karte ist, siehe [Adresse oder Position korrigieren](site-detail#relocate).",
      ],
      fr: [
        "Pour ajouter un seul site, choisissez « + » au-dessus de la liste (« Ajouter une adresse »). Saisissez la rue, le numéro et la ville et prenez une proposition. L’analyse du nouveau site démarre d’elle-même.",
        "Pour supprimer un site, faites un clic droit sur son marqueur, ou ouvrez le site et utilisez « Autres actions ». L’analyse et les notes du site sont supprimées ; c’est irréversible. Pour en supprimer plusieurs, utilisez « Sélectionner des sites » dans le menu « … » au-dessus de la liste.",
        "Si un site doit seulement sortir des totaux, mettez plutôt son statut d’examen sur « Refuser ». Il reste alors dans la liste, voir [statut d’examen](review#status).",
        "Les lignes d’un fichier qui n’ont pas pu être placées figurent au-dessus de la liste : « n lignes pas encore sur la carte ». Cliquez sur le crayon (« Corriger l’adresse »), choisissez le bon endroit ou saisissez des coordonnées, puis « Analyser » : la ligne rejoint la carte avec toutes les autres données du fichier, comme la somme assurée et le plafond. « Supprimer la ligne » la retire. Pour un site déjà sur la carte, voir [corriger l’adresse ou la position](site-detail#relocate).",
      ],
    },
  },
  {
    id: "portfolios",
    title: { en: "Portfolios and saving", de: "Portfolios und Speichern", fr: "Portefeuilles et enregistrement" },
    body: {
      en: [
        "There is no save button. Every change is saved by itself on this computer, and the header shows “Autosaved”. “Saving failed” means the last change is not stored yet: check the free disk space before you close the app.",
        "The portfolio name at the top left opens the list of portfolios. There you create, rename and delete them. Deleting a portfolio removes all its sites and cannot be undone.",
        "“Open saved portfolio (.drm)…” reads a file from a colleague or an earlier export. The app asks whether to merge it into the open portfolio or to open it as a new one. To keep a state for comparison, use “Save snapshot” on the [dashboard](dashboard).",
      ],
      de: [
        "Einen Speichern-Knopf gibt es nicht. Jede Änderung wird von selbst auf diesem Computer gespeichert, oben steht „Automatisch gespeichert“. „Speichern fehlgeschlagen“ heißt, dass die letzte Änderung noch nicht gesichert ist: Prüfe den freien Speicherplatz, bevor du die App schließt.",
        "Der Portfolioname oben links öffnet die Liste der Portfolios. Dort legst du sie an, benennst sie um und löschst sie. Das Löschen entfernt alle Standorte des Portfolios und lässt sich nicht rückgängig machen.",
        "„Gespeichertes Portfolio öffnen (.drm)…“ liest eine Datei aus dem Team oder einem früheren Export. Die App fragt, ob sie mit dem geöffneten Portfolio zusammengeführt oder als neues geöffnet werden soll. Einen Stand zum Vergleichen hältst du mit „Stand speichern“ auf dem [Dashboard](dashboard) fest.",
      ],
      fr: [
        "Il n’y a pas de bouton d’enregistrement. Chaque modification est enregistrée d’elle-même sur cet ordinateur ; l’en-tête indique « Enregistrement automatique ». « Échec de l’enregistrement » signifie que la dernière modification n’est pas encore sauvegardée : vérifiez l’espace disque avant de fermer l’application.",
        "Le nom du portefeuille en haut à gauche ouvre la liste des portefeuilles. Vous pouvez y en créer, renommer et supprimer. Supprimer un portefeuille retire tous ses sites ; c’est irréversible.",
        "« Ouvrir un portefeuille enregistré (.drm)… » lit un fichier d’un collègue ou d’un export antérieur. L’application demande s’il faut le fusionner avec le portefeuille ouvert ou l’ouvrir comme nouveau. Pour garder un état à comparer, utilisez « Enregistrer l’état » dans le [tableau de bord](dashboard).",
      ],
    },
  },
  {
    id: "command-menu",
    title: { en: "Command menu", de: "Befehlsmenü", fr: "Menu de commandes" },
    body: {
      en: [
        "`⌘K` on a Mac or `Ctrl+K` on Windows opens a search over everything. Type the name of a site to jump to it, or the name of a function.",
        "It finds sites, new portfolio and import, the pages, map layers, panels, appearance and language.",
      ],
      de: [
        "`⌘K` am Mac oder `Strg+K` unter Windows öffnet eine Suche über alles. Tippe den Namen eines Standorts, um hinzuspringen, oder den Namen einer Funktion.",
        "Sie findet Standorte, neues Portfolio und Import, die Seiten, Kartenebenen, Seitenbereiche, Erscheinungsbild und Sprache.",
      ],
      fr: [
        "`⌘K` sur Mac ou `Ctrl+K` sous Windows ouvre une recherche globale. Tapez le nom d’un site pour y aller, ou le nom d’une fonction.",
        "Elle trouve les sites, le nouveau portefeuille et l’import, les pages, les couches de la carte, les panneaux, l’apparence et la langue.",
      ],
    },
    figure: {
      shot: "command-menu",
      caption: {
        en: "The command menu after typing “hail”.",
        de: "Das Befehlsmenü nach der Eingabe „hagel“.",
        fr: "Le menu de commandes après la saisie d’un mot sur la grêle.",
      },
      legend: {
        en: ["Type part of a name or function.", "Pages on the topic.", "Map layers to switch on or off."],
        de: ["Einen Teil eines Namens oder einer Funktion eintippen.", "Seiten zum Thema.", "Kartenebenen zum Ein- und Ausschalten."],
        fr: ["Tapez une partie d’un nom ou d’une fonction.", "Les pages sur ce sujet.", "Les couches de la carte à afficher ou à masquer."],
      },
    },
  },
  {
    id: "shortcuts",
    title: { en: "Keyboard shortcuts", de: "Tastenkürzel", fr: "Raccourcis clavier" },
    body: {
      en: ["On Windows, `Ctrl` takes the place of `⌘`. The single letters work only while no text field is active."],
      de: ["Unter Windows steht `Strg` für `⌘`. Die einzelnen Buchstaben wirken nur, solange kein Textfeld aktiv ist."],
      fr: ["Sous Windows, `Ctrl` remplace `⌘`. Les lettres seules n’agissent que si aucun champ de texte n’est actif."],
    },
    table: {
      head: {
        en: ["Key", "Where", "What it does"],
        de: ["Taste", "Wo", "Was sie tut"],
        fr: ["Touche", "Où", "Effet"],
      },
      rows: {
        en: [
          ["`⌘K` / `Ctrl+K`", "Everywhere", "Command menu"],
          ["`⌘B` / `Ctrl+B`", "Everywhere", "Show or hide the menu on the left"],
          ["`⌘Z` / `Ctrl+Z`", "Map", "Undo the last boundary edit"],
          ["`↑` `↓`", "Map (click it first)", "Previous or next site"],
          ["`←` `→`", "Site in detail", "Previous or next site"],
          ["`Enter`", "Review", "The main button, for example “Confirm boundary · next”"],
          ["`Enter`, `E`, `N`", "[“Check boundaries on the map”](review#check-on-map)", "Confirm and next, correct, next without confirming"],
          ["`Enter`, `Esc`", "Search in the list", "Open the best match, clear the search"],
          ["`Enter`, `Esc`", "Import preview, editing a row", "Apply or cancel the edit"],
          ["`Tab`, then `Enter`", "Dashboard table", "Open the focused row"],
          ["`Esc`", "Map", "End selecting sites, close adding an address, cancel drawing a hail track"],
        ],
        de: [
          ["`⌘K` / `Strg+K`", "Überall", "Befehlsmenü"],
          ["`⌘B` / `Strg+B`", "Überall", "Menü links ein- oder ausblenden"],
          ["`⌘Z` / `Strg+Z`", "Karte", "Letzten Schritt an einer Grenze zurücknehmen"],
          ["`↑` `↓`", "Karte (vorher anklicken)", "Voriger oder nächster Standort"],
          ["`←` `→`", "Standort im Detail", "Voriger oder nächster Standort"],
          ["`Enter`", "Prüfung", "Der Hauptknopf, etwa „Grenze bestätigen · weiter“"],
          ["`Enter`, `E`, `N`", "[„Grenzen auf der Karte prüfen“](review#check-on-map)", "Bestätigen und weiter, korrigieren, weiter ohne Bestätigung"],
          ["`Enter`, `Esc`", "Suche in der Liste", "Besten Treffer öffnen, Suche leeren"],
          ["`Enter`, `Esc`", "Importvorschau, Zeile bearbeiten", "Änderung übernehmen oder abbrechen"],
          ["`Tab`, dann `Enter`", "Tabelle im Dashboard", "Zeile mit dem Fokus öffnen"],
          ["`Esc`", "Karte", "Auswahl beenden, Adresseingabe schließen, Zeichnen eines Hagelzugs abbrechen"],
        ],
        fr: [
          ["`⌘K` / `Ctrl+K`", "Partout", "Menu de commandes"],
          ["`⌘B` / `Ctrl+B`", "Partout", "Afficher ou masquer le menu à gauche"],
          ["`⌘Z` / `Ctrl+Z`", "Carte", "Annuler la dernière modification d’une limite"],
          ["`↑` `↓`", "Carte (cliquez dessus d’abord)", "Site précédent ou suivant"],
          ["`←` `→`", "Site en détail", "Site précédent ou suivant"],
          ["`Entrée`", "Vérification", "Le bouton principal, par exemple « Confirmer la limite · suivant »"],
          ["`Entrée`, `E`, `N`", "[« Vérifier les limites sur la carte »](review#check-on-map)", "Confirmer et passer au suivant, corriger, suivant sans confirmer"],
          ["`Entrée`, `Échap`", "Recherche dans la liste", "Ouvrir le meilleur résultat, vider la recherche"],
          ["`Entrée`, `Échap`", "Aperçu d’import, modification d’une ligne", "Appliquer ou annuler la modification"],
          ["`Tab`, puis `Entrée`", "Tableau du tableau de bord", "Ouvrir la ligne active"],
          ["`Échap`", "Carte", "Terminer la sélection, fermer l’ajout d’adresse, annuler le tracé d’un couloir de grêle"],
        ],
      },
    },
  },
];

export const MAP_PAGE = sectionsPage(SECTIONS);
