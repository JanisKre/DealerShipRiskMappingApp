import { type Section, sectionsPage } from "@/components/docs-guide";

/**
 * The dashboard: key figures, warnings, filters, what counts towards which
 * total, the table and own dashboards.
 */

const SECTIONS: Section[] = [
  {
    id: "key-figures",
    title: { en: "The six key figures", de: "Die sechs Kennzahlen", fr: "Les six chiffres clés" },
    body: {
      en: [
        "The dashboard sums up the open portfolio. Read the line under each figure first: it says how many sites the figure rests on and how much of it is estimated.",
        "Every tile has an ⓘ with what it shows, how it is calculated and its limitations. Site names and contract data in all pictures on this page are made up.",
      ],
      de: [
        "Das Dashboard fasst das geöffnete Portfolio zusammen. Lies zuerst die Zeile unter jeder Zahl: Sie sagt, auf wie vielen Standorten die Zahl beruht und wie viel davon geschätzt ist.",
        "Jede Kachel hat ein ⓘ mit Bedeutung, Rechenweg und Einschränkungen. Standortnamen und Vertragsdaten in allen Bildern dieser Seite sind erfunden.",
      ],
      fr: [
        "Le tableau de bord résume le portefeuille ouvert. Lisez d’abord la ligne sous chaque chiffre : elle indique sur combien de sites il repose et quelle part est estimée.",
        "Chaque tuile a un ⓘ avec sa signification, son calcul et ses limites. Les noms de sites et les données de contrat de toutes les images de cette page sont inventés.",
      ],
    },
    figure: {
      shot: "dashboard-tiles",
      caption: {
        en: "Key figures of a sample portfolio of 24 sites, two of them without a vehicle count.",
        de: "Kennzahlen eines Beispielportfolios mit 24 Standorten, zwei davon ohne Fahrzeugzahl.",
        fr: "Chiffres clés d’un portefeuille d’exemple de 24 sites, dont deux sans nombre de véhicules.",
      },
      legend: {
        en: [
          "The “Provisional” notice: what is still missing before the figures are complete.",
          "Vehicles counted or entered, summed over the sites shown.",
          "Exposure: the value of these vehicles. Shares from estimates or sums insured are named below the figure.",
          "Hail EAL per year, gross, and how many sites it covers.",
          "The accumulation with the highest exposure. Here there is none: no two sites lie within 10 km.",
          "Sites in hail zone 4 or higher and their share of the exposure.",
        ],
        de: [
          "Der Hinweis „Vorläufig“: was noch fehlt, bis die Zahlen vollständig sind.",
          "Gezählte oder eingetragene Fahrzeuge, summiert über die angezeigten Standorte.",
          "Exposure: der Wert dieser Fahrzeuge. Anteile aus Schätzungen oder Versicherungssummen stehen unter der Zahl.",
          "Hagel-EAL pro Jahr, brutto, und wie viele Standorte sie abdeckt.",
          "Die Kumulation mit dem höchsten Exposure. Hier gibt es keine: Keine zwei Standorte liegen im Umkreis von 10 km.",
          "Standorte in Hagelzone 4 oder höher und ihr Anteil am Exposure.",
        ],
        fr: [
          "Le message « Provisoire » : ce qui manque encore pour que les chiffres soient complets.",
          "Véhicules comptés ou saisis, additionnés sur les sites affichés.",
          "Exposition : la valeur de ces véhicules. Les parts issues d’estimations ou de sommes assurées figurent sous le chiffre.",
          "EAL grêle par an, brute, et le nombre de sites couverts.",
          "Le cumul avec l’exposition la plus élevée. Ici, il n’y en a pas : aucun site n’a de voisin à moins de 10 km.",
          "Sites en zone de grêle 4 ou plus et leur part de l’exposition.",
        ],
      },
    },
    table: {
      head: {
        en: ["Figure", "How it is made", "Watch out for"],
        de: ["Kennzahl", "Wie sie entsteht", "Worauf du achten solltest"],
        fr: ["Chiffre", "Comment il est obtenu", "À surveiller"],
      },
      rows: {
        en: [
          ["Locations", "All sites shown. Declined ones are listed as “of which n declined, not in the sums”.", "Sites still being analyzed are counted but have no figures yet."],
          ["Vehicles", "Your own count, else the detection. Without a detection model an estimate from the area; the line below says for how many sites.", "The stock on the image date, not today."],
          ["Exposure", "Vehicles × value per vehicle. A site without a count enters with its declared sum insured.", "An average value per vehicle. Not the sum insured of the portfolio."],
          ["Hail EAL per year", "Sum of the hail EAL of all sites with a vehicle count, gross.", "“from x of y sites”: sites without a count are missing, so the true sum is likely higher."],
          ["Largest accumulation", "Sites chained via neighbors within the accumulation radius, over the whole portfolio.", "A chain can be much longer than the radius. See [accumulations](hail-scenarios#accumulations)."],
          ["In hail zone ≥ 4", "Number of sites in zone 4 to 6 and their share of the exposure.", "The review note about high zones starts at 5, not at 4."],
        ],
        de: [
          ["Standorte", "Alle angezeigten Standorte. Abgelehnte stehen als „davon n abgelehnt, nicht in den Summen“ dabei.", "Standorte in Analyse zählen mit, haben aber noch keine Zahlen."],
          ["Fahrzeuge", "Deine eigene Zahl, sonst die Erkennung. Ohne Erkennungsmodell eine Schätzung aus der Fläche; die Zeile darunter nennt die Zahl der Standorte.", "Der Bestand am Tag der Aufnahme, nicht der von heute."],
          ["Exposure", "Fahrzeuge × Wert je Fahrzeug. Ein Standort ohne Zählung geht mit seiner gemeldeten Versicherungssumme ein.", "Ein Durchschnittswert je Fahrzeug. Nicht die Versicherungssumme des Portfolios."],
          ["Hagel-EAL pro Jahr", "Summe der Hagel-EAL aller Standorte mit Fahrzeugzahl, brutto.", "„aus x von y Standorten“: Standorte ohne Zahl fehlen, die wahre Summe liegt also eher höher."],
          ["Größte Kumulation", "Standorte, die über Nachbarn im Kumulationsradius verkettet sind, über das ganze Portfolio.", "Eine Kette kann viel länger sein als der Radius. Siehe [Kumulationen](hail-scenarios#accumulations)."],
          ["In Hagelzone ≥ 4", "Zahl der Standorte in Zone 4 bis 6 und ihr Anteil am Exposure.", "Der Prüfhinweis zu hohen Zonen beginnt bei 5, nicht bei 4."],
        ],
        fr: [
          ["Sites", "Tous les sites affichés. Les sites refusés figurent comme « dont n refusés, hors des totaux ».", "Les sites en cours d’analyse sont comptés mais n’ont pas encore de chiffres."],
          ["Véhicules", "Votre propre nombre, sinon la détection. Sans modèle de détection, une estimation de surface ; la ligne en dessous indique pour combien de sites.", "Le stock à la date de l’image, pas celui d’aujourd’hui."],
          ["Exposition", "Véhicules × valeur par véhicule. Un site sans comptage entre avec sa somme assurée déclarée.", "Une valeur moyenne par véhicule. Pas la somme assurée du portefeuille."],
          ["EAL grêle par an", "Somme des EAL grêle de tous les sites avec nombre de véhicules, brute.", "« sur x des y sites » : les sites sans nombre manquent, la vraie somme est donc plutôt plus élevée."],
          ["Plus grand cumul", "Sites chaînés par des voisins dans le rayon de cumul, sur tout le portefeuille.", "Une chaîne peut être bien plus longue que le rayon. Voir [cumuls](hail-scenarios#accumulations)."],
          ["En zone de grêle ≥ 4", "Nombre de sites en zone 4 à 6 et leur part de l’exposition.", "Le point à vérifier sur les zones élevées commence à 5, pas à 4."],
        ],
      },
    },
  },
  {
    id: "provisional",
    title: { en: "“Provisional”: when the figures are not complete", de: "„Vorläufig“: wenn die Zahlen nicht vollständig sind", fr: "« Provisoire » : quand les chiffres sont incomplets" },
    body: {
      en: [
        "The notice at the top lists what is missing: sites without a vehicle count, reported rows without a location, and open review points. If an image is missing or a count is only estimated, a button there reanalyzes these sites. Open review points start with “Review (n)” at the top, and rows without a location are above the location list on the map.",
        "“provisional · a/b analyzed” under a figure means the analysis is still running. Wait for it before you quote a sum.",
        "Rows without a location are in no figure at all, not even in the number of locations. The notice names them with their sum insured, so that you can see how much is missing.",
        "After a change of parameters the app calculates everything again by itself. Until that is done, an export is blocked.",
      ],
      de: [
        "Der Hinweis oben nennt, was fehlt: Standorte ohne Fahrzeugzahl, gemeldete Zeilen ohne Standort und offene Prüfpunkte. Fehlt ein Luftbild oder ist eine Zahl nur geschätzt, analysiert ein Knopf dort diese Standorte neu. Offene Prüfpunkte startest du oben mit „Prüfen (n)“, Zeilen ohne Standort stehen auf der Karte über der Standortliste.",
        "„vorläufig · a/b analysiert“ unter einer Zahl heißt, dass die Analyse noch läuft. Warte sie ab, bevor du eine Summe nennst.",
        "Zeilen ohne Standort stecken in keiner Zahl, nicht einmal in der Zahl der Standorte. Der Hinweis nennt sie mit ihrer Versicherungssumme, damit du siehst, wie viel fehlt.",
        "Nach einer Änderung der Parameter rechnet die App alles von selbst neu. Bis das fertig ist, ist der Export gesperrt.",
      ],
      fr: [
        "Le message en haut énumère ce qui manque : sites sans nombre de véhicules, lignes déclarées sans emplacement et points encore à vérifier. S’il manque une image ou si un nombre est seulement estimé, un bouton y réanalyse ces sites. Les points ouverts se traitent avec « Vérifier (n) » en haut, et les lignes sans emplacement figurent au-dessus de la liste des sites sur la carte.",
        "« provisoire · a/b analysés » sous un chiffre signifie que l’analyse est en cours. Attendez la fin avant de citer une somme.",
        "Les lignes sans emplacement ne figurent dans aucun chiffre, pas même dans le nombre de sites. Le message les indique avec leur somme assurée, pour que vous voyiez combien il manque.",
        "Après une modification des paramètres, l’application recalcule tout d’elle-même. L’export reste bloqué jusqu’à la fin.",
      ],
    },
  },
  {
    id: "review-notes",
    title: { en: "Review notes and their rules", de: "Prüfhinweise und ihre Regeln", fr: "Points à vérifier et leurs règles" },
    body: {
      en: [
        "“Review notes” lists sites that a fixed rule has flagged, with the rule next to the note. A note is a request to look, not a decline. The limits in the table are the defaults; those marked with * can be changed under [parameters](parameters).",
      ],
      de: [
        "„Prüfhinweise“ listet Standorte, die eine feste Regel markiert hat, mit der Regel direkt am Hinweis. Ein Hinweis ist eine Bitte hinzusehen, keine Ablehnung. Die Grenzwerte der Tabelle sind die Voreinstellungen; die mit * lassen sich unter [Parameter](parameters) ändern.",
      ],
      fr: [
        "« Points à vérifier » énumère les sites signalés par une règle fixe, avec la règle à côté. Un point est une invitation à regarder, pas un refus. Les seuils du tableau sont les valeurs par défaut ; ceux marqués * se modifient sous [paramètres](parameters).",
      ],
    },
    table: {
      head: {
        en: ["Level", "Rule", "What to do"],
        de: ["Stufe", "Regel", "Was tun"],
        fr: ["Niveau", "Règle", "Que faire"],
      },
      rows: {
        en: [
          ["Critical", "Hail zone 5 or higher*", "Check terms and hail protection at the site."],
          ["Critical", "Accumulation with at least €50 million exposure*", "Check capacity and the need for reinsurance."],
          ["Check – data mostly estimated", "The same accumulation rule, but more than half of the exposure is estimated", "Complete the counts first, then judge."],
          ["Warning", "One site causes at least 20 % of the hail EAL*. Only from 5 counted sites, with at least half of all sites counted.", "Check outline and count of this site: an error there moves the whole sum."],
          ["Warning", "Parking spaces over capacity: more vehicles than the lot should hold*", "Check whether the outline is too small or the count too high. Very dense lots exist too."],
          ["Warning", "Boundary confidence of 30 % or less*", "Check or draw the [boundary](boundaries#confirm-or-correct)."],
          ["Warning", "0 vehicles detected", "Check outline and image."],
          ["Warning", "No aerial image could be loaded for the count", "Reanalyze the site."],
          ["Warning", "Hail zone only estimated from weather data", "Add or correct the postcode."],
        ],
        de: [
          ["Kritisch", "Hagelzone 5 oder höher*", "Bedingungen und Hagelschutz am Standort prüfen."],
          ["Kritisch", "Kumulation mit mindestens 50 Mio. € Exposure*", "Kapazität und Rückversicherungsbedarf prüfen."],
          ["Prüfen – Datenbasis geschätzt", "Dieselbe Kumulationsregel, aber mehr als die Hälfte des Exposures ist geschätzt", "Erst die Zählungen vervollständigen, dann urteilen."],
          ["Warnung", "Ein Standort verursacht mindestens 20 % der Hagel-EAL*. Erst ab 5 gezählten Standorten, wenn mindestens die Hälfte aller gezählt ist.", "Umriss und Zahl dieses Standorts prüfen: Ein Fehler dort verschiebt die ganze Summe."],
          ["Warnung", "Stellplätze überbelegt: mehr Fahrzeuge, als das Gelände fassen dürfte*", "Prüfen, ob der Umriss zu klein oder die Zahl zu hoch ist. Sehr dicht belegte Höfe gibt es auch."],
          ["Warnung", "Sicherheit der Grenze 30 % oder weniger*", "[Grenze](boundaries#confirm-or-correct) prüfen oder zeichnen."],
          ["Warnung", "0 Fahrzeuge erkannt", "Umriss und Luftbild prüfen."],
          ["Warnung", "Für die Zählung war kein Luftbild ladbar", "Den Standort neu analysieren."],
          ["Warnung", "Hagelzone nur aus Wetterdaten geschätzt", "Postleitzahl ergänzen oder korrigieren."],
        ],
        fr: [
          ["Critique", "Zone de grêle 5 ou plus*", "Vérifier les conditions et la protection grêle du site."],
          ["Critique", "Cumul avec au moins 50 millions d’euros d’exposition*", "Vérifier la capacité et le besoin de réassurance."],
          ["À vérifier – données estimées", "Même règle de cumul, mais plus de la moitié de l’exposition est estimée", "Compléter d’abord les comptages, puis juger."],
          ["Avertissement", "Un site représente au moins 20 % de l’EAL grêle*. Seulement à partir de 5 sites comptés, la moitié au moins de tous les sites étant comptée.", "Vérifier le contour et le nombre de ce site : une erreur y déplace toute la somme."],
          ["Avertissement", "Places de stationnement en surcapacité : plus de véhicules que le terrain ne devrait en contenir*", "Vérifier si le contour est trop petit ou le nombre trop élevé. Des terrains très denses existent aussi."],
          ["Avertissement", "Confiance de la limite de 30 % ou moins*", "Vérifier ou tracer la [limite](boundaries#confirm-or-correct)."],
          ["Avertissement", "0 véhicule détecté", "Vérifier le contour et l’image."],
          ["Avertissement", "Aucune image aérienne n’a pu être chargée pour le comptage", "Réanalyser le site."],
          ["Avertissement", "Zone de grêle seulement estimée d’après des données météo", "Ajouter ou corriger le code postal."],
        ],
      },
    },
    after: {
      en: ["Review notes and the review queue are not the same. The notes follow these portfolio rules and disappear when the cause is gone. The [review queue](review#queue) is the list you work through and close."],
      de: ["Prüfhinweise und Prüfliste sind nicht dasselbe. Die Hinweise folgen diesen Portfolioregeln und verschwinden, wenn die Ursache weg ist. Die [Prüfliste](review#queue) ist die Liste, die du abarbeitest und abschließt."],
      fr: ["Les points à vérifier et la file de vérification sont deux choses. Les points suivent ces règles et disparaissent avec leur cause. La [file de vérification](review#queue) est la liste que vous traitez et clôturez."],
    },
  },
  {
    id: "other-tiles",
    title: { en: "The other tiles", de: "Die übrigen Kacheln", fr: "Les autres tuiles" },
    body: {
      en: ["These tiles are below the key figures. You can hide any of them."],
      de: ["Diese Kacheln stehen unter den Kennzahlen. Jede davon lässt sich ausblenden."],
      fr: ["Ces tuiles se trouvent sous les chiffres clés. Chacune peut être masquée."],
    },
    table: {
      head: {
        en: ["Tile", "What it answers"],
        de: ["Kachel", "Welche Frage sie beantwortet"],
        fr: ["Tuile", "La question à laquelle elle répond"],
      },
      rows: {
        en: [
          ["Location table", "Every site in one row, to sort and search."],
          ["Largest accumulations", "Which sites could one hailstorm hit together, and how much of the underwriting capacity is used? See [hail scenarios and accumulations](hail-scenarios#accumulations)."],
          ["Hail accumulation (storm model)", "Which sites do the same hailstorms hit, and what does new business add? Needs an installed hail model, see [accumulation by hailstorms](hail-scenarios#storm-model)."],
          ["Top locations by hail EAL", "Which sites carry most of the expected loss?"],
          ["Hail zone distribution", "How are sites or exposure spread over zones 1 to 6?"],
          ["Changes since analysis", "Is there a newer image, radar hail nearby or an open point since the last analysis? It looks only when you ask."],
          ["As-if history", "What would past hail days have cost today’s portfolio? It uses only the days you have loaded, and it is a stress test, not an annual average."],
          ["Stock over time, Stock on archived images", "Is the counted stock typical for the site? See [stock over time](stock-over-time)."],
        ],
        de: [
          ["Standorttabelle", "Jeder Standort in einer Zeile, zum Sortieren und Suchen."],
          ["Größte Kumulationen", "Welche Standorte könnte ein Hagelunwetter gemeinsam treffen, und wie viel der Zeichnungskapazität ist belegt? Siehe [Hagel-Szenarien und Kumulationen](hail-scenarios#accumulations)."],
          ["Hagelkumulation (Sturmmodell)", "Welche Standorte treffen dieselben Hagelunwetter, und was kommt durch Neugeschäft dazu? Braucht ein installiertes Hagelmodell, siehe [Kumulation nach Hagelunwettern](hail-scenarios#storm-model)."],
          ["Top-Standorte nach Hagel-EAL", "Welche Standorte tragen den größten Teil des erwarteten Schadens?"],
          ["Hagelzonen-Verteilung", "Wie verteilen sich Standorte oder Exposure auf die Zonen 1 bis 6?"],
          ["Änderungen seit der Analyse", "Gibt es seit der letzten Analyse ein neueres Bild, Radar-Hagel in der Nähe oder einen offenen Punkt? Geprüft wird nur auf Knopfdruck."],
          ["As-if-Historie", "Was hätten vergangene Hageltage das heutige Portfolio gekostet? Sie nutzt nur die geladenen Tage und ist ein Stresstest, kein Jahresmittel."],
          ["Bestand über die Zeit, Bestand auf Archivbildern", "Ist der gezählte Bestand typisch für den Standort? Siehe [Bestand über die Zeit](stock-over-time)."],
        ],
        fr: [
          ["Tableau des sites", "Chaque site sur une ligne, à trier et à rechercher."],
          ["Plus grands cumuls", "Quels sites un même orage de grêle pourrait-il toucher, et quelle part de la capacité de souscription est utilisée ? Voir [scénarios de grêle et cumuls](hail-scenarios#accumulations)."],
          ["Cumul grêle (modèle de tempêtes)", "Quels sites les mêmes orages de grêle touchent-ils, et qu’y ajoutent les affaires nouvelles ? Nécessite un modèle grêle installé, voir [cumul par orages de grêle](hail-scenarios#storm-model)."],
          ["Principaux sites par EAL grêle", "Quels sites portent l’essentiel du sinistre attendu ?"],
          ["Répartition par zone de grêle", "Comment les sites ou l’exposition se répartissent-ils entre les zones 1 à 6 ?"],
          ["Changements depuis l’analyse", "Y a-t-il depuis la dernière analyse une image plus récente, de la grêle radar à proximité ou un point ouvert ? La recherche se fait seulement à la demande."],
          ["Historique as-if", "Qu’auraient coûté des jours de grêle passés au portefeuille actuel ? Il n’utilise que les jours chargés ; c’est un test de résistance, pas une moyenne annuelle."],
          ["Stock dans le temps, Stock sur images d’archive", "Le stock compté est-il habituel pour le site ? Voir [stock dans le temps](stock-over-time)."],
        ],
      },
    },
  },
  {
    id: "filters",
    title: { en: "Filters: what they change", de: "Filter: was sie ändern", fr: "Filtres : ce qu’ils changent" },
    body: {
      en: [
        "The filters above the tiles apply to the key figures, the table and most tiles at once. They change what you see, never the data. “Reset filters” shows everything again.",
        "Each filter appears only if the portfolio has data for it:",
      ],
      de: [
        "Die Filter über den Kacheln gelten zugleich für Kennzahlen, Tabelle und die meisten Kacheln. Sie ändern, was du siehst, nie die Daten. „Filter zurücksetzen“ zeigt wieder alles.",
        "Jeder Filter erscheint nur, wenn das Portfolio dazu Daten hat:",
      ],
      fr: [
        "Les filtres au-dessus des tuiles s’appliquent à la fois aux chiffres clés, au tableau et à la plupart des tuiles. Ils changent ce que vous voyez, jamais les données. « Réinitialiser les filtres » affiche tout à nouveau.",
        "Chaque filtre n’apparaît que si le portefeuille contient les données :",
      ],
    },
    list: {
      en: [
        "Hail zone: 1 to 6, or “No zone”. From the postcode.",
        "Analysis status: “Analyzed”, “Pending” (no result yet) or “Check boundary”.",
        "Hail protection: seen, none, unclear or not answered. From the [site questions](ai-memo), answered by you or by the AI; shown once a site has an answer.",
        "Business type: existing or new. From the import or the site; shown if the portfolio holds both.",
        "Sub-portfolio, sales partner, group: the values from the import file or the contract data of the sites.",
        "Boundary source: only sites with an “Estimated boundary (circle)”.",
        "Accumulation: set when you choose one in the table or on the map.",
      ],
      de: [
        "Hagelzone: 1 bis 6 oder „Ohne Zone“. Aus der Postleitzahl.",
        "Analysestatus: „Analysiert“, „Ausstehend“ (noch kein Ergebnis) oder „Grenze prüfen“.",
        "Hagelschutz: erkennbar, keiner, unklar oder nicht beantwortet. Aus den [Standort-Fragen](ai-memo), beantwortet von dir oder der KI; erscheint, sobald ein Standort eine Antwort hat.",
        "Geschäftsart: Bestand oder neu. Aus dem Import oder vom Standort; erscheint, wenn das Portfolio beides enthält.",
        "Teilportfolio, Vertriebspartner, Gruppe: die Werte aus der Importdatei oder den Vertragsdaten der Standorte.",
        "Grenzquelle: nur Standorte mit „Geschätzte Grenze (Kreis)“.",
        "Kumulation: gesetzt, wenn du eine in der Tabelle oder auf der Karte wählst.",
      ],
      fr: [
        "Zone de grêle : 1 à 6, ou « Sans zone ». D’après le code postal.",
        "Statut d’analyse : « Analysés », « En attente » (pas encore de résultat) ou « Limite à vérifier ».",
        "Protection grêle : visible, aucune, incertaine ou sans réponse. D’après les [questions sur le site](ai-memo), avec réponse de vous ou de l’IA ; affiché dès qu’un site a une réponse.",
        "Type d’affaire : existant ou nouveau. D’après l’import ou le site ; affiché si le portefeuille contient les deux.",
        "Sous-portefeuille, partenaire commercial, groupe : les valeurs du fichier importé ou des données de contrat des sites.",
        "Source de la limite : seulement les sites avec « Limite estimée (cercle) ».",
        "Cumul : défini quand vous en choisissez un dans le tableau ou sur la carte.",
      ],
    },
    after: {
      en: [
        "Accumulations are the exception. A storm does not stop at a filter, so they are always formed over the whole portfolio. If one contains sites you have filtered out, the figure says “incl. n locations outside the filter”. The table and the review notes show every accumulation that touches the filter. The review queue also covers the whole portfolio.",
        "The search field of the table narrows only the table. The sums above stay as they are.",
      ],
      de: [
        "Kumulationen sind die Ausnahme. Ein Unwetter macht vor einem Filter nicht halt, deshalb entstehen sie immer über das ganze Portfolio. Enthält eine davon ausgefilterte Standorte, steht dort „inkl. n Standorte außerhalb des Filters“. Tabelle und Prüfhinweise zeigen jede Kumulation, die den Filter berührt. Auch die Prüfliste umfasst das ganze Portfolio.",
        "Das Suchfeld der Tabelle grenzt nur die Tabelle ein. Die Summen darüber bleiben, wie sie sind.",
      ],
      fr: [
        "Les cumuls font exception. Un orage ne s’arrête pas à un filtre ; ils sont donc toujours formés sur tout le portefeuille. Si un cumul contient des sites filtrés, le chiffre indique « y compris n sites hors filtre ». Le tableau et les points à vérifier montrent chaque cumul touché par le filtre. La file de vérification couvre aussi tout le portefeuille.",
        "Le champ de recherche du tableau ne restreint que le tableau. Les sommes au-dessus ne changent pas.",
      ],
    },
  },
  {
    id: "what-counts",
    title: { en: "What counts where", de: "Was wo mitzählt", fr: "Ce qui compte et où" },
    body: {
      en: [
        "Whether a site enters a sum depends on its review status, its business type and its count. A declined site carries the note “declined, not in the sums”. Storms on the map still count it. A drawn corridor counts every site inside it, whatever its status or business type.",
      ],
      de: [
        "Ob ein Standort in eine Summe eingeht, hängt von Prüfstatus, Geschäftsart und Zählung ab. Ein abgelehnter Standort trägt den Vermerk „abgelehnt, nicht in den Summen“. Unwetter auf der Karte zählen ihn trotzdem. Ein gezeichneter Korridor zählt jeden Standort darin, unabhängig von Status und Geschäftsart.",
      ],
      fr: [
        "L’entrée d’un site dans une somme dépend de son statut d’examen, de son type d’affaire et de son comptage. Un site refusé porte la mention « refusé, hors totaux ». Les orages sur la carte le comptent quand même. Un corridor tracé compte chaque site qu’il contient, quels que soient le statut et le type d’affaire.",
      ],
    },
    table: {
      head: {
        en: ["Site", "Vehicles, exposure, EAL", "Accumulations, capacity", "Storm on the map", "Export"],
        de: ["Standort", "Fahrzeuge, Exposure, EAL", "Kumulationen, Kapazität", "Unwetter auf der Karte", "Export"],
        fr: ["Site", "Véhicules, exposition, EAL", "Cumuls, capacité", "Orage sur la carte", "Export"],
      },
      rows: {
        en: [
          ["Open, Write", "Yes", "Yes", "Existing business: yes", "Row and totals"],
          ["With conditions", "Yes, unchanged. The conditions are only noted.", "Yes", "Existing business: yes", "Row and totals"],
          ["Decline", "No. Only the bars of the hail zone chart and the as-if history still count it.", "No", "Existing business: still counted, marked as declined in the export of the event", "Row yes, totals no"],
          ["New business", "Yes", "Yes", "No, unless you choose “Include new business” under “Details”", "Row and totals"],
          ["No count, sum insured declared", "Exposure yes, vehicles and EAL no", "Yes, with the sum insured", "Yes, with the sum insured", "Row with a remark"],
          ["0 vehicles detected", "Vehicles 0, no EAL. Exposure only with a declared sum insured. A 0 you entered yourself counts with €0 in exposure and EAL.", "With the declared sum insured, else €0", "The same", "Row with a remark"],
          ["Filtered out", "No", "Yes", "Yes", "As you choose: “Filtered selection” or “Whole portfolio”"],
          ["Row without a location", "No", "No", "No", "Named in the check before the export"],
        ],
        de: [
          ["Offen, Zeichnen", "Ja", "Ja", "Bestandsgeschäft: ja", "Zeile und Summen"],
          ["Mit Auflagen", "Ja, unverändert. Die Auflagen werden nur vermerkt.", "Ja", "Bestandsgeschäft: ja", "Zeile und Summen"],
          ["Ablehnen", "Nein. Nur die Balken der Hagelzonen-Verteilung und die As-if-Historie zählen ihn noch mit.", "Nein", "Bestandsgeschäft: zählt weiter mit, im Export des Ereignisses als abgelehnt markiert", "Zeile ja, Summen nein"],
          ["Neugeschäft", "Ja", "Ja", "Nein, außer du wählst unter „Details“ „Neugeschäft einbeziehen“", "Zeile und Summen"],
          ["Keine Zählung, Versicherungssumme gemeldet", "Exposure ja, Fahrzeuge und EAL nein", "Ja, mit der Versicherungssumme", "Ja, mit der Versicherungssumme", "Zeile mit Hinweis"],
          ["0 Fahrzeuge erkannt", "Fahrzeuge 0, keine EAL. Exposure nur mit gemeldeter Versicherungssumme. Eine von dir eingetragene 0 zählt mit 0 € in Exposure und EAL.", "Mit der gemeldeten Versicherungssumme, sonst 0 €", "Ebenso", "Zeile mit Hinweis"],
          ["Ausgefiltert", "Nein", "Ja", "Ja", "Wie du wählst: „Gefilterte Auswahl“ oder „Ganzes Portfolio“"],
          ["Zeile ohne Standort", "Nein", "Nein", "Nein", "Genannt in der Prüfung vor dem Export"],
        ],
        fr: [
          ["Ouvert, Souscrire", "Oui", "Oui", "Portefeuille existant : oui", "Ligne et totaux"],
          ["Avec conditions", "Oui, inchangé. Les conditions sont seulement notées.", "Oui", "Portefeuille existant : oui", "Ligne et totaux"],
          ["Refuser", "Non. Seuls les barres de la répartition par zone de grêle et l’historique as-if le comptent encore.", "Non", "Portefeuille existant : toujours compté, marqué comme refusé dans l’export de l’événement", "Ligne oui, totaux non"],
          ["Affaire nouvelle", "Oui", "Oui", "Non, sauf si vous choisissez « Inclure les affaires nouvelles » sous « Détails »", "Ligne et totaux"],
          ["Pas de comptage, somme assurée déclarée", "Exposition oui, véhicules et EAL non", "Oui, avec la somme assurée", "Oui, avec la somme assurée", "Ligne avec remarque"],
          ["0 véhicule détecté", "0 véhicule, pas d’EAL. Exposition seulement avec une somme assurée déclarée. Un 0 saisi par vous compte pour 0 € d’exposition et d’EAL.", "Avec la somme assurée déclarée, sinon 0 €", "De même", "Ligne avec remarque"],
          ["Filtré", "Non", "Oui", "Oui", "Selon votre choix : « Sélection filtrée » ou « Portefeuille entier »"],
          ["Ligne sans emplacement", "Non", "Non", "Non", "Indiquée dans le contrôle avant l’export"],
        ],
      },
    },
    after: {
      en: ["The as-if history follows the dashboard filter and counts all analyzed sites in it, including new business and declined ones. Filter first if you want existing business only."],
      de: ["Die As-if-Historie folgt dem Filter des Dashboards und zählt darin alle analysierten Standorte, auch Neugeschäft und abgelehnte. Filtere vorher, wenn du nur Bestandsgeschäft sehen willst."],
      fr: ["L’historique as-if suit le filtre du tableau de bord et compte tous les sites analysés qu’il contient, y compris les affaires nouvelles et les sites refusés. Filtrez d’abord si vous voulez seulement le portefeuille existant."],
    },
    more: { page: "review", label: { en: "Review and status", de: "Prüfen und Status", fr: "Vérification et statut" } },
  },
  {
    id: "table-columns",
    title: { en: "The location table", de: "Die Standorttabelle", fr: "Le tableau des sites" },
    body: {
      en: [
        "By default the table shows name, hail zone, vehicles, exposure and hail EAL, sorted by hail EAL. Sites without a count follow after the counted ones, ordered by exposure.",
        "“Columns” adds postcode, maximum indemnity, deductible, review status, image date, “EAL ‰ of exposure” and contract number. The column “EAL ‰ of exposure” helps you compare a small site with a large one.",
        "Click a column header to sort, again to reverse, a third time to return to the hail EAL. The table shows 25 rows per page. A click on a row opens the site.",
      ],
      de: [
        "Ab Werk zeigt die Tabelle Name, Hagelzone, Fahrzeuge, Exposure und Hagel-EAL, sortiert nach Hagel-EAL. Standorte ohne Zählung folgen nach den gezählten, geordnet nach Exposure.",
        "„Spalten“ ergänzt Postleitzahl, Höchstentschädigung, Selbstbehalt, Prüfstatus, Bilddatum, „EAL ‰ Exposure“ und Vertragsnummer. Mit „EAL ‰ Exposure“ vergleichst du einen kleinen Standort mit einem großen.",
        "Ein Klick auf einen Spaltenkopf sortiert, ein zweiter kehrt um, ein dritter führt zurück zur Hagel-EAL. Die Tabelle zeigt 25 Zeilen pro Seite. Ein Klick auf eine Zeile öffnet den Standort.",
      ],
      fr: [
        "Par défaut, le tableau montre nom, zone de grêle, véhicules, exposition et EAL grêle, trié par EAL grêle. Les sites sans comptage suivent les sites comptés, par exposition.",
        "« Colonnes » ajoute code postal, indemnité maximale, franchise, statut d’examen, date de l’image, « EAL ‰ de l'exposition » et numéro de contrat. La colonne « EAL ‰ de l'exposition » sert à comparer un petit site avec un grand.",
        "Un clic sur un en-tête trie, un deuxième inverse, un troisième revient à l’EAL grêle. Le tableau affiche 25 lignes par page. Un clic sur une ligne ouvre le site.",
      ],
    },
  },
  {
    id: "customize",
    title: { en: "Arrange the tiles", de: "Kacheln anordnen", fr: "Disposer les tuiles" },
    body: {
      en: [
        "“Customize dashboard” shows, hides and reorders tiles; “Reset layout” restores the original order. The layout belongs to this computer and applies to every portfolio.",
        "Hiding a tile changes no figure and no report.",
      ],
      de: [
        "„Dashboard anpassen“ blendet Kacheln ein und aus und ordnet sie um; „Layout zurücksetzen“ stellt die ursprüngliche Reihenfolge her. Die Anordnung gehört zu diesem Computer und gilt für alle Portfolios.",
        "Eine ausgeblendete Kachel ändert keine Zahl und keinen Bericht.",
      ],
      fr: [
        "« Personnaliser le tableau de bord » affiche, masque et réordonne les tuiles ; « Réinitialiser la disposition » rétablit l’ordre d’origine. La disposition est liée à cet ordinateur et vaut pour tous les portefeuilles.",
        "Masquer une tuile ne change aucun chiffre ni aucun rapport.",
      ],
    },
  },
  {
    id: "own-dashboards",
    title: { en: "Your own dashboards", de: "Eigene Dashboards", fr: "Vos propres tableaux de bord" },
    body: {
      en: [
        "Next to “Overview” you can create more tabs with “New dashboard”. Without AI the app creates a ready-made one, “Portfolio overview”. With an [AI provider](settings#ai-assistant) you describe in the chat what you want to see, and “Change in chat” adjusts it later.",
        "The figures on these tabs come from the same calculation as the overview. The AI chooses and arranges tiles; it does not calculate.",
        "The tabs belong to the app, not to one portfolio: open another portfolio and they show its figures. Deleting a tab removes only the view, not the data.",
      ],
      de: [
        "Neben „Übersicht“ legst du mit „Neues Dashboard“ weitere Tabs an. Ohne KI erstellt die App eine fertige Vorlage, „Portfolio-Überblick“. Mit einem [KI-Anbieter](settings#ai-assistant) beschreibst du im Chat, was du sehen willst, und passt es später über „Im Chat ändern“ an.",
        "Die Zahlen auf diesen Tabs stammen aus derselben Berechnung wie die Übersicht. Die KI wählt und ordnet Kacheln, sie rechnet nicht.",
        "Die Tabs gehören zur App, nicht zu einem Portfolio: Öffnest du ein anderes, zeigen sie dessen Zahlen. Das Löschen eines Tabs entfernt nur die Ansicht, nicht die Daten.",
      ],
      fr: [
        "À côté de « Vue d'ensemble », vous créez d’autres onglets avec « Nouveau tableau de bord ». Sans IA, l’application en crée un tout prêt, « Vue d'ensemble du portefeuille ». Avec un [fournisseur d’IA](settings#ai-assistant), vous décrivez dans le chat ce que vous voulez voir, puis l’ajustez avec « Modifier dans le chat ».",
        "Les chiffres de ces onglets viennent du même calcul que la vue d’ensemble. L’IA choisit et dispose les tuiles ; elle ne calcule pas.",
        "Les onglets appartiennent à l’application, pas à un portefeuille : si vous en ouvrez un autre, ils montrent ses chiffres. Supprimer un onglet n’efface que la vue, pas les données.",
      ],
    },
  },
  {
    id: "export",
    title: { en: "Export and compare", de: "Exportieren und vergleichen", fr: "Exporter et comparer" },
    body: {
      en: [
        "“Export” asks first which sites you want: the filtered selection or the whole portfolio. Accumulations in the export always cover the whole portfolio.",
        "“Save snapshot” under “More actions” keeps the present state. “Compare” later shows, site by site, what has changed since then or against another portfolio.",
      ],
      de: [
        "„Exportieren“ fragt zuerst, welche Standorte du willst: die gefilterte Auswahl oder das ganze Portfolio. Kumulationen im Export umfassen immer das ganze Portfolio.",
        "„Stand speichern“ unter „Weitere Aktionen“ hält den jetzigen Stand fest. „Vergleichen“ zeigt später Standort für Standort, was sich seitdem oder gegenüber einem anderen Portfolio geändert hat.",
      ],
      fr: [
        "« Exporter » demande d’abord quels sites vous voulez : la sélection filtrée ou le portefeuille entier. Les cumuls de l’export couvrent toujours tout le portefeuille.",
        "« Enregistrer l’état » sous « Plus d’actions » conserve l’état actuel. « Comparer » montre plus tard, site par site, ce qui a changé depuis ou par rapport à un autre portefeuille.",
      ],
    },
    more: { page: "reports", label: { en: "Reports and export", de: "Berichte und Export", fr: "Rapports et export" } },
  },
];

export const DASHBOARD_PAGE = sectionsPage(SECTIONS);
