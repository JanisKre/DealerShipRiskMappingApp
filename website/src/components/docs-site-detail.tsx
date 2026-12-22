import { type Section, sectionsPage } from "@/components/docs-guide";

/**
 * One site in detail: header, key figures, the four tabs, the different
 * percentages and how to correct a vehicle count.
 */

const SECTIONS: Section[] = [
  {
    id: "overview",
    title: { en: "What the top of the page says", de: "Was oben steht", fr: "Ce que montre le haut de la fenêtre" },
    body: {
      en: [
        "Open a site with the arrow in the location list, a row in the dashboard table or a right-click on its marker. The top shows the result in three figures and everything that needs your attention.",
        "Red notices are critical underwriting points, for example a high hail zone or a maximum indemnity that is reached. Yellow ones are warnings, for example an unchecked boundary or an old image. Site names and contract data in all pictures on this page are made up.",
      ],
      de: [
        "Du öffnest einen Standort über den Pfeil in der Standortliste, eine Zeile der Tabelle im Dashboard oder einen Rechtsklick auf seinen Marker. Oben stehen das Ergebnis in drei Zahlen und alles, was deine Aufmerksamkeit braucht.",
        "Rote Hinweise sind kritische Underwriting-Punkte, etwa eine hohe Hagelzone oder eine erreichte Höchstentschädigung. Gelbe sind Warnungen, etwa eine ungeprüfte Grenze oder ein altes Luftbild. Standortnamen und Vertragsdaten in allen Bildern dieser Seite sind erfunden.",
      ],
      fr: [
        "Ouvrez un site par la flèche dans la liste, une ligne du tableau de bord ou un clic droit sur son marqueur. Le haut de la fenêtre montre le résultat en trois chiffres et tout ce qui demande votre attention.",
        "Les messages rouges sont des points critiques pour la souscription, par exemple une zone de grêle élevée ou une indemnité maximale atteinte. Les jaunes sont des avertissements, par exemple une limite non vérifiée ou une image ancienne. Les noms de sites et les données de contrat de toutes les images de cette page sont inventés.",
      ],
    },
    figure: {
      shot: "site-summary",
      caption: {
        en: "The top of a site: title, actions, key figures and notices.",
        de: "Der Kopf eines Standorts: Titel, Aktionen, Kennzahlen und Hinweise.",
        fr: "Le haut d’un site : titre, actions, chiffres clés et messages.",
      },
      legend: {
        en: [
          "Name with hail zone, business type and “Check boundary” if the outline is still open.",
          "“Confirm boundary”: the outline is right as it is.",
          "“Report”: a PDF of this site.",
          "Expected hail loss per year, gross, with the rank within the portfolio.",
          "Notice: the exposure is at or above the maximum indemnity of the contract.",
          "The four tabs described below.",
        ],
        de: [
          "Name mit Hagelzone, Geschäftsart und „Grenze prüfen“, solange der Umriss offen ist.",
          "„Grenze bestätigen“: Der Umriss stimmt so.",
          "„Bericht“: ein PDF zu diesem Standort.",
          "Erwarteter Hagelschaden pro Jahr, brutto, mit dem Rang im Portfolio.",
          "Hinweis: Das Exposure liegt bei oder über der Höchstentschädigung des Vertrags.",
          "Die vier Reiter, die unten beschrieben sind.",
        ],
        fr: [
          "Nom avec zone de grêle, type d’affaire et « Vérifier la limite » tant que le contour reste à vérifier.",
          "« Confirmer la limite » : le contour est correct tel quel.",
          "« Rapport » : un PDF de ce site.",
          "Sinistre grêle annuel attendu, brut, avec le rang dans le portefeuille.",
          "Message : l’exposition atteint ou dépasse l’indemnité maximale du contrat.",
          "Les quatre onglets décrits ci-dessous.",
        ],
      },
    },
    table: {
      head: {
        en: ["Figure", "What it is", "What it is not"],
        de: ["Zahl", "Was sie ist", "Was sie nicht ist"],
        fr: ["Chiffre", "Ce que c’est", "Ce que ce n’est pas"],
      },
      rows: {
        en: [
          ["Expected hail loss per year (EAL)", "The average hail loss per year over many years, before deductible and maximum indemnity.", "Not a premium, and not the loss of one storm."],
          ["Rank r of n", "Position by hail EAL among the sites with an EAL. Shown only from three such sites. Sites without a vehicle count have no rank.", "Not a rating of quality."],
          ["Vehicles", "Vehicles inside the boundary on the day the image was taken, or the number you entered.", "Not the stock of today."],
          ["Exposure (vehicle stock)", "Vehicles × value per vehicle. Without a count: the declared sum insured. Without a detection model and a sum insured: an estimate from the area.", "Not the sum insured."],
        ],
        de: [
          ["Erwarteter Hagelschaden pro Jahr (EAL)", "Der durchschnittliche Hagelschaden pro Jahr über viele Jahre, vor Selbstbehalt und Höchstentschädigung.", "Keine Prämie und nicht der Schaden eines Unwetters."],
          ["Rang r von n", "Platz nach Hagel-EAL unter den Standorten mit EAL. Erscheint erst ab drei solchen Standorten. Ohne Fahrzeugzahl gibt es keinen Rang.", "Keine Bewertung der Güte."],
          ["Fahrzeuge", "Fahrzeuge innerhalb der Grenze am Tag der Aufnahme oder die von dir eingetragene Zahl.", "Nicht der Bestand von heute."],
          ["Exposure (Fahrzeugbestand)", "Fahrzeuge × Wert je Fahrzeug. Ohne Zählung: die gemeldete Versicherungssumme. Ohne Erkennungsmodell und Versicherungssumme: eine Schätzung aus der Fläche.", "Nicht die Versicherungssumme."],
        ],
        fr: [
          ["Sinistre grêle annuel attendu (EAL)", "Le sinistre grêle moyen par an sur de nombreuses années, avant franchise et indemnité maximale.", "Ni une prime, ni le sinistre d’un seul orage."],
          ["Rang r sur n", "Position selon l’EAL grêle parmi les sites avec une EAL. Affiché à partir de trois sites de ce type. Sans nombre de véhicules, pas de rang.", "Pas une note de qualité."],
          ["Véhicules", "Véhicules dans la limite le jour de la prise de vue, ou le nombre que vous avez saisi.", "Pas le stock d’aujourd’hui."],
          ["Exposition (parc de véhicules)", "Véhicules × valeur par véhicule. Sans comptage : la somme assurée déclarée. Sans modèle de détection ni somme assurée : une estimation d’après la surface.", "Pas la somme assurée."],
        ],
      },
    },
  },
  {
    id: "risk-tab",
    title: { en: "Tab “Risk”", de: "Reiter „Risiko“", fr: "Onglet « Risque »" },
    body: {
      en: [
        "This tab shows how the hail EAL comes about, line by line. You can check it with a calculator; small differences come from rounded figures on screen.",
        "The [worked example](traceability#worked-example) explains each factor; the [hail model](hail-model#zone-and-eal) explains why two sites in the same zone can have different EALs. “Where the values come from” names the source of every value.",
        "The “hazard level” there is only the hail zone in words: 1 very low, 2 low, 3 moderate, 4 high, 5 and 6 very high. It is not a tariff class.",
        "The net line applies the deductible and maximum indemnity of the contract per event. It says which of the two it applied. If neither is entered as an amount, net equals gross. The loss scenario line is a separate question: what one storm would cost if it damaged the given share of the exposure.",
      ],
      de: [
        "Dieser Reiter zeigt Zeile für Zeile, wie die Hagel-EAL entsteht. Du kannst sie mit dem Taschenrechner prüfen; kleine Abweichungen kommen von den gerundeten Zahlen am Bildschirm.",
        "Das [Rechenbeispiel](traceability#worked-example) erklärt jeden Faktor, das [Hagelmodell](hail-model#zone-and-eal), warum zwei Standorte derselben Zone verschiedene EAL haben können. „Woher die Werte kommen“ nennt zu jedem Wert die Quelle.",
        "Die „Gefährdungsstufe“ dort ist nur die Hagelzone in Worten: 1 sehr gering, 2 gering, 3 mittel, 4 hoch, 5 und 6 sehr hoch. Sie ist keine Tarifklasse.",
        "Die Netto-Zeile wendet Selbstbehalt und Höchstentschädigung des Vertrags je Ereignis an. Sie nennt, was davon abgezogen ist. Ist keines als Betrag erfasst, ist netto gleich brutto. Das Schadenszenario beantwortet eine andere Frage: was ein einzelnes Unwetter kosten würde, wenn es den genannten Anteil der Exposure beschädigt.",
      ],
      fr: [
        "Cet onglet montre ligne par ligne comment l’EAL grêle est obtenue. Vous pouvez la vérifier avec une calculatrice ; de petits écarts viennent des chiffres arrondis à l’écran.",
        "L’[exemple de calcul](traceability#worked-example) explique chaque facteur ; le [modèle de grêle](hail-model#zone-and-eal), pourquoi deux sites d’une même zone peuvent avoir des EAL différentes. « D’où viennent les valeurs » indique la source de chaque valeur.",
        "Le « niveau d’aléa » qui y figure n’est que la zone de grêle en mots : 1 très faible, 2 faible, 3 modéré, 4 élevé, 5 et 6 très élevé. Ce n’est pas une classe tarifaire.",
        "La ligne nette applique la franchise et l’indemnité maximale du contrat par événement. Elle précise laquelle est appliquée. Si aucune n’est saisie sous forme de montant, le net est égal au brut. Le scénario de sinistre répond à une autre question : ce que coûterait un seul orage s’il endommageait la part indiquée de l’exposition.",
      ],
    },
    figure: {
      shot: "eal-breakdown",
      caption: {
        en: "The calculation of the hail EAL for one site, with the sources unfolded.",
        de: "Die Berechnung der Hagel-EAL für einen Standort, mit aufgeklappten Quellen.",
        fr: "Le calcul de l’EAL grêle d’un site, avec les sources dépliées.",
      },
      legend: {
        en: [
          "The formula with the values of this site. The result is gross.",
          "The same EAL after deductible and maximum indemnity.",
          "The loss scenario, gross and net. Here the maximum indemnity caps it.",
          "Where each value comes from, and what is not certain about it.",
        ],
        de: [
          "Die Formel mit den Werten dieses Standorts. Das Ergebnis ist brutto.",
          "Dieselbe EAL nach Selbstbehalt und Höchstentschädigung.",
          "Das Schadenszenario, brutto und netto. Hier begrenzt es die Höchstentschädigung.",
          "Woher jeder Wert stammt und was daran unsicher ist.",
        ],
        fr: [
          "La formule avec les valeurs de ce site. Le résultat est brut.",
          "La même EAL après franchise et indemnité maximale.",
          "Le scénario de sinistre, brut et net. Ici, l’indemnité maximale le plafonne.",
          "L’origine de chaque valeur et ce qui reste incertain.",
        ],
      },
    },
    more: { page: "hail-model", label: { en: "Hail risk scoring", de: "Hagelrisiko-Bewertung", fr: "Évaluation du risque de grêle" } },
  },
  {
    id: "weakest-assumptions",
    title: { en: "Weakest assumptions", de: "Schwächste Annahmen", fr: "Hypothèses les plus fragiles" },
    body: {
      en: [
        "This list says where the result of the site is most likely wrong. Fixed rules produce it, without AI, and it changes no figure.",
        "Each point is marked as decisive, notable or general, and says in which direction the true EAL may differ. Work from the top: a decisive point, such as a missing count or an estimated circle, can change the result completely. General points apply to nearly every site.",
      ],
      de: [
        "Diese Liste sagt, wo das Ergebnis des Standorts am ehesten falsch liegt. Sie entsteht nach festen Regeln, ohne KI, und ändert keine Zahl.",
        "Jeder Punkt ist als tragend, deutlich oder allgemein markiert und nennt, in welche Richtung die tatsächliche EAL abweichen kann. Geh von oben nach unten vor: Ein tragender Punkt, etwa eine fehlende Zählung oder ein geschätzter Kreis, kann das Ergebnis ganz verändern. Allgemeine Punkte gelten für fast jeden Standort.",
      ],
      fr: [
        "Cette liste indique où le résultat du site risque le plus d’être faux. Elle est établie par des règles fixes, sans IA, et ne modifie aucun chiffre.",
        "Chaque point est qualifié de décisif, notable ou général et précise dans quel sens l’EAL réelle peut s’écarter. Commencez par le haut : un point décisif, comme un comptage absent ou un cercle estimé, peut changer complètement le résultat. Les points généraux valent pour presque tous les sites.",
      ],
    },
    list: {
      en: [
        "No count, or only an estimate from the area: reanalyze, or enter a count.",
        "Estimated circle or unchecked boundary: check it, see [lot boundaries](boundaries).",
        "Old image, or a stock that is not typical: compare the [image series](stock-over-time).",
        "Default values for frequency and loss: true for every portfolio without own claims data, see [calibration](hail-model#calibration).",
        "Hail protection is not considered: nets, canopies and halls would lower the EAL. The app does not deduct them; record them in the notes.",
      ],
      de: [
        "Keine Zählung oder nur eine Schätzung aus der Fläche: neu analysieren oder eine Zahl eintragen.",
        "Geschätzter Kreis oder ungeprüfte Grenze: prüfen, siehe [Grundstücksgrenzen](boundaries).",
        "Altes Luftbild oder ein untypischer Bestand: die [Bildreihe](stock-over-time) vergleichen.",
        "Standardwerte für Häufigkeit und Schaden: gilt für jedes Portfolio ohne eigene Schadendaten, siehe [Kalibrierung](hail-model#calibration).",
        "Hagelschutz ist nicht berücksichtigt: Netze, Überdachungen und Hallen würden die EAL senken. Die App zieht sie nicht ab; halte sie in den Notizen fest.",
      ],
      fr: [
        "Pas de comptage, ou seulement une estimation d’après la surface : réanalysez ou saisissez un nombre.",
        "Cercle estimé ou limite non vérifiée : vérifiez-la, voir [limites de terrain](boundaries).",
        "Image ancienne ou stock inhabituel : comparez la [série d’images](stock-over-time).",
        "Valeurs par défaut pour la fréquence et le sinistre : vrai pour tout portefeuille sans données de sinistres propres, voir [calibration](hail-model#calibration).",
        "La protection grêle n’est pas prise en compte : filets, auvents et halls réduiraient l’EAL. L’application ne les déduit pas ; notez-les dans les notes.",
      ],
    },
  },
  {
    id: "hail-history",
    title: { en: "Hail history and radar", de: "Hagelhistorie und Radar", fr: "Historique de grêle et radar" },
    body: {
      en: [
        "Both boxes are for context and do not enter the hail EAL. They help you explain a result, not calculate it.",
        "The hail history shows the days with hail observed at the nearest suitable station of the German weather service (DWD), with its distance. A hail day counts whatever the size of the hailstones. Many stations ended these observations around 2011, so read the period next to the station name: “0.8 hail days per year, 1990–2003” says nothing about the last ten years.",
        "“Radar hail cells (DWD)” lists cells near the site that the app has seen. “no hit since …” names the day this computer’s own radar archive begins; the DWD offers only the last 48 hours, so the app knows nothing about earlier days. Radar shows where hail was likely, not that it damaged vehicles.",
      ],
      de: [
        "Beide Kästen dienen der Einordnung und fließen nicht in die Hagel-EAL ein. Sie helfen, ein Ergebnis zu erklären, nicht es zu berechnen.",
        "Die Hagelhistorie zeigt die Tage mit beobachtetem Hagel an der nächsten geeigneten Station des Deutschen Wetterdiensts (DWD) samt Entfernung. Ein Hageltag zählt unabhängig von der Korngröße. Viele Stationen haben diese Beobachtung um 2011 beendet, lies also den Zeitraum neben dem Stationsnamen: „0,8 Hageltage/Jahr, 1990–2003“ sagt nichts über die letzten zehn Jahre.",
        "„Radar-Hagelzellen (DWD)“ listet Zellen in der Nähe auf, die die App gesehen hat. „kein Treffer seit …“ nennt den Tag, an dem das Radararchiv dieses Computers beginnt; der DWD bietet nur die letzten 48 Stunden an, über frühere Tage weiß die App also nichts. Radar zeigt, wo Hagel wahrscheinlich war, nicht, dass er Fahrzeuge beschädigt hat.",
      ],
      fr: [
        "Ces deux blocs servent de contexte et n’entrent pas dans l’EAL grêle. Ils aident à expliquer un résultat, pas à le calculer.",
        "L’historique de grêle montre les jours de grêle observés à la station adaptée la plus proche du service météo allemand (DWD), avec sa distance. Un jour compte quelle que soit la taille des grêlons. Beaucoup de stations ont cessé ces observations vers 2011 ; lisez donc la période à côté du nom : « 0,8 jour de grêle par an, 1990–2003 » ne dit rien des dix dernières années.",
        "« Cellules de grêle radar (DWD) » énumère les cellules proches vues par l’application. « aucun passage depuis le … » indique le jour où commence l’archive radar de cet ordinateur ; le DWD ne fournit que les dernières 48 heures, l’application ne sait donc rien des jours antérieurs. Le radar montre où la grêle était probable, pas qu’elle a endommagé des véhicules.",
      ],
    },
    more: { page: "hail-model", label: { en: "Hail history in detail", de: "Hagelhistorie im Detail", fr: "L’historique de grêle en détail" } },
  },
  {
    id: "site-tab",
    title: { en: "Tab “Site & vehicles”", de: "Reiter „Gelände & Fahrzeuge“", fr: "Onglet « Site & véhicules »" },
    body: {
      en: [
        "Two questions are answered here: is the outline right, and is the count right? Answer them in this order, because only vehicles inside the outline count.",
        "“Parcel boundary” shows the outline on the aerial image with its area and confidence, and up to four other suggestions. How to judge and correct it is on the page [lot boundaries](boundaries#confirm-or-correct).",
        "“Vehicles” shows the count and names the image it was made on: source, capture date and resolution. “Image series and other images” lets you compare earlier images, see [stock over time](stock-over-time).",
      ],
      de: [
        "Hier beantwortest du zwei Fragen: Stimmt der Umriss, und stimmt die Zahl? In dieser Reihenfolge, denn nur Fahrzeuge innerhalb des Umrisses zählen.",
        "„Grundstücksgrenze“ zeigt den Umriss auf dem Luftbild mit Fläche und Sicherheit, dazu bis zu vier andere Vorschläge. Wie du ihn beurteilst und korrigierst, steht auf der Seite [Grundstücksgrenzen](boundaries#confirm-or-correct).",
        "„Fahrzeuge“ zeigt die Zahl und nennt das Bild, auf dem gezählt wurde: Quelle, Aufnahmedatum und Auflösung. „Bildreihe und weitere Bilder“ vergleicht frühere Aufnahmen, siehe [Bestand über die Zeit](stock-over-time).",
      ],
      fr: [
        "Cet onglet répond à deux questions : le contour est-il juste, et le nombre est-il juste ? Dans cet ordre, car seuls les véhicules dans le contour comptent.",
        "« Limite de parcelle » montre le contour sur l’image aérienne avec sa surface et sa confiance, ainsi que jusqu’à quatre autres propositions. La page [limites de terrain](boundaries#confirm-or-correct) explique comment le juger et le corriger.",
        "« Véhicules » montre le nombre et l’image du comptage : source, date de prise de vue et résolution. « Série d’images et autres images » compare des prises de vue antérieures, voir [stock dans le temps](stock-over-time).",
      ],
    },
    figure: {
      shot: "vehicle-count",
      caption: {
        en: "The vehicle count of a site. Image source of the count: DOP20 Baden-Württemberg.",
        de: "Die Fahrzeugzahl eines Standorts. Bildquelle der Zählung: DOP20 Baden-Württemberg.",
        fr: "Le nombre de véhicules d’un site. Source de l’image du comptage : DOP20 Baden-Württemberg.",
      },
      legend: {
        en: [
          "The number found by the vehicle detection.",
          "The image behind it, with date, age and resolution.",
          "“Correct count”: enter your own number.",
        ],
        de: [
          "Die Zahl aus der Fahrzeugerkennung.",
          "Das Bild dahinter, mit Datum, Alter und Auflösung.",
          "„Zahl korrigieren“: eine eigene Zahl eintragen.",
        ],
        fr: [
          "Le nombre trouvé par la détection des véhicules.",
          "L’image utilisée, avec date, âge et résolution.",
          "« Corriger le nombre » : saisir votre propre nombre.",
        ],
      },
    },
  },
  {
    id: "correct-count",
    title: { en: "Correct a vehicle count and undo it", de: "Fahrzeugzahl korrigieren und zurücknehmen", fr: "Corriger un nombre de véhicules et revenir en arrière" },
    figure: {
      shot: "count-correction",
      caption: {
        en: "The form behind “Correct count”. The number 284 is an example.",
        de: "Das Formular hinter „Zahl korrigieren“. Die Zahl 284 ist ein Beispiel.",
        fr: "Le formulaire derrière « Corriger le nombre ». Le nombre 284 est un exemple.",
      },
      legend: {
        en: [
          "The number the app counted. It stays on record.",
          "Your number: a whole number, 0 or more.",
          "“Save vehicle count” applies it.",
          "“Cancel” closes the form without a change.",
        ],
        de: [
          "Die Zahl, die die App gezählt hat. Sie bleibt gespeichert.",
          "Deine Zahl: eine ganze Zahl ab 0.",
          "„Fahrzeugzahl speichern“ übernimmt sie.",
          "„Abbrechen“ schließt das Formular ohne Änderung.",
        ],
        fr: [
          "Le nombre compté par l’application. Il reste enregistré.",
          "Votre nombre : un entier à partir de 0.",
          "« Enregistrer le nombre de véhicules » l’applique.",
          "« Annuler » ferme le formulaire sans modification.",
        ],
      },
    },
    body: {
      en: [
        "Correct the count when the outline is right but the number is not: vehicles hidden under a canopy, a wrong detection, or a reliable figure from the dealer. If the outline is wrong, correct the outline instead.",
      ],
      de: [
        "Korrigiere die Zahl, wenn der Umriss stimmt, die Zahl aber nicht: Fahrzeuge unter einem Vordach, eine Fehlerkennung oder eine verlässliche Angabe vom Händler. Ist der Umriss falsch, korrigiere den Umriss.",
      ],
      fr: [
        "Corrigez le nombre si le contour est juste mais pas le nombre : véhicules sous un auvent, détection erronée ou chiffre fiable du concessionnaire. Si le contour est faux, corrigez le contour.",
      ],
    },
    list: {
      en: [
        "Choose “Correct count”, type a whole number and choose “Save vehicle count”. A message shows the exposure before and after.",
        "Exposure, hail EAL, rank and accumulation follow at once. The change is written to the history with date and initials.",
        "Your number stays valid when the site is analyzed or counted again, until you remove it.",
        "To go back, choose “Change” and then “Use detected count”. An empty field cannot be saved.",
        "0 is a real entry: it means the lot is empty. Exposure and hail EAL are then €0, even if a sum insured is declared, and the site counts as counted. If you do not know the number, keep the detected count.",
      ],
      de: [
        "Wähle „Zahl korrigieren“, gib eine ganze Zahl ein und wähle „Fahrzeugzahl speichern“. Eine Meldung zeigt das Exposure vorher und nachher.",
        "Exposure, Hagel-EAL, Rang und Kumulation ziehen sofort nach. Die Änderung steht mit Datum und Kürzel im Verlauf.",
        "Deine Zahl bleibt gültig, auch wenn der Standort neu analysiert oder gezählt wird, bis du sie entfernst.",
        "Zurück geht es mit „Ändern“ und dann „Erkannte Zahl nutzen“. Ein leeres Feld lässt sich nicht speichern.",
        "0 ist eine echte Angabe: Sie heißt, dass der Hof leer ist. Exposure und Hagel-EAL sind dann 0 €, auch wenn eine Versicherungssumme gemeldet ist, und der Standort gilt als gezählt. Weißt du die Zahl nicht, bleib bei der erkannten Zahl.",
      ],
      fr: [
        "Choisissez « Corriger le nombre », saisissez un nombre entier puis « Enregistrer le nombre de véhicules ». Un message montre l’exposition avant et après.",
        "Exposition, EAL grêle, rang et cumul suivent aussitôt. La modification figure dans l’historique avec date et initiales.",
        "Votre nombre reste valable même si le site est réanalysé ou recompté, jusqu’à ce que vous le retiriez.",
        "Pour revenir en arrière, choisissez « Modifier » puis « Utiliser le nombre détecté ». Un champ vide ne peut pas être enregistré.",
        "0 est une vraie valeur : elle signifie que le terrain est vide. L’exposition et l’EAL grêle sont alors de 0 €, même si une somme assurée est déclarée, et le site est considéré comme compté. Si vous ne connaissez pas le nombre, gardez le nombre détecté.",
      ],
    },
  },
  {
    id: "zero-or-unavailable",
    title: { en: "0 vehicles or image unavailable?", de: "0 Fahrzeuge oder Luftbild nicht verfügbar?", fr: "0 véhicule ou image indisponible ?" },
    body: {
      en: ["These are two different things. The app keeps them apart, and so should you. The table is about a detected 0, not one you entered yourself."],
      de: ["Das sind zwei verschiedene Dinge. Die App hält sie auseinander, und du solltest das auch. Die Tabelle meint eine erkannte 0, keine von dir eingetragene."],
      fr: ["Ce sont deux choses différentes. L’application les distingue, et vous devriez le faire aussi. Le tableau concerne un 0 détecté, pas un 0 que vous avez saisi."],
    },
    table: {
      head: {
        en: ["", "0 vehicles", "Not counted, image unavailable"],
        de: ["", "0 Fahrzeuge", "Nicht gezählt, Luftbild nicht verfügbar"],
        fr: ["", "0 véhicule", "Non compté, image indisponible"],
      },
      rows: {
        en: [
          ["What happened", "An image was searched, and nothing was found inside the outline.", "No image could be loaded. Nothing was searched."],
          ["Hail EAL", "None", "None"],
          ["Exposure", "From the declared sum insured, if there is one", "From the declared sum insured, if there is one"],
          ["Usual causes", "Outline on the wrong plot, empty or new lot, vehicles in a hall or under a roof", "Image service not reachable, no connection"],
          ["What to do", "Look at the outline first, then at the image", "“Reanalyze” later, or enter a count"],
        ],
        de: [
          ["Was geschah", "Ein Bild wurde ausgewertet, und im Umriss fand sich nichts.", "Kein Bild ließ sich laden. Ausgewertet wurde nichts."],
          ["Hagel-EAL", "Keine", "Keine"],
          ["Exposure", "Aus der gemeldeten Versicherungssumme, falls vorhanden", "Aus der gemeldeten Versicherungssumme, falls vorhanden"],
          ["Übliche Ursachen", "Umriss auf dem falschen Grundstück, leerer oder neuer Hof, Fahrzeuge in einer Halle oder unter einem Dach", "Bilddienst nicht erreichbar, keine Verbindung"],
          ["Was tun", "Erst den Umriss ansehen, dann das Bild", "Später „Neu analysieren“ oder eine Zahl eintragen"],
        ],
        fr: [
          ["Ce qui s’est passé", "Une image a été examinée et rien n’a été trouvé dans le contour.", "Aucune image n’a pu être chargée. Rien n’a été examiné."],
          ["EAL grêle", "Aucune", "Aucune"],
          ["Exposition", "D’après la somme assurée déclarée, si elle existe", "D’après la somme assurée déclarée, si elle existe"],
          ["Causes habituelles", "Contour sur la mauvaise parcelle, terrain vide ou neuf, véhicules dans un hall ou sous un toit", "Service d’images injoignable, pas de connexion"],
          ["Que faire", "Regarder d’abord le contour, puis l’image", "« Réanalyser » plus tard, ou saisir un nombre"],
        ],
      },
    },
  },
  {
    id: "contract-tab",
    title: { en: "Tab “Contract & notes”", de: "Reiter „Vertrag & Notizen“", fr: "Onglet « Contrat & notes »" },
    body: {
      en: [
        "Your decision, your notes and the contract data. Most fields arrive with the import and can be changed here.",
        "A field is saved when you leave it. An emptied field removes the value; an entry the app cannot read as a number keeps the old one. Notes save themselves shortly after you stop typing. The review status is explained under [review status](review#status).",
      ],
      de: [
        "Deine Entscheidung, deine Notizen und die Vertragsdaten. Die meisten Felder kommen mit dem Import und lassen sich hier ändern.",
        "Ein Feld wird gespeichert, sobald du es verlässt. Ein geleertes Feld entfernt den Wert; lässt sich eine Eingabe nicht als Zahl lesen, bleibt der alte Wert. Notizen speichern sich kurz nach dem Tippen selbst. Den Prüfstatus erklärt die Seite [Prüfstatus](review#status).",
      ],
      fr: [
        "Votre décision, vos notes et les données de contrat. La plupart des champs viennent de l’import et se modifient ici.",
        "Un champ est enregistré dès que vous le quittez. Un champ vidé supprime la valeur ; une saisie illisible comme nombre conserve l’ancienne. Les notes s’enregistrent d’elles-mêmes peu après la frappe. Le statut d’examen est expliqué sous [statut d’examen](review#status).",
      ],
    },
    figure: {
      shot: "contract-net",
      caption: {
        en: "Contract data of a site. Names and amounts are made up.",
        de: "Vertragsdaten eines Standorts. Namen und Beträge sind erfunden.",
        fr: "Données de contrat d’un site. Noms et montants sont inventés.",
      },
      legend: {
        en: [
          "New or existing business. Only existing business counts as an insured neighbor, and storms on the map count new business only on request.",
          "The declared sum insured. It is the exposure only as long as there is no count.",
          "The value per vehicle for this site. It replaces the portfolio’s average.",
          "The most the contract pays per event.",
          "The deductible per event, as an amount in euros.",
          "The number of vehicles the dealer stated. Shown for comparison only.",
          "Counted against declared. A difference is a reason to ask, not a finding.",
        ],
        de: [
          "Neu- oder Bestandsgeschäft. Nur Bestandsgeschäft gilt als versicherter Nachbar, und Unwetter auf der Karte zählen Neugeschäft nur auf Wunsch mit.",
          "Die gemeldete Versicherungssumme. Sie ist nur dann das Exposure, wenn es keine Zählung gibt.",
          "Der Wert je Fahrzeug für diesen Standort. Er ersetzt den Durchschnitt des Portfolios.",
          "Der höchste Betrag, den der Vertrag je Ereignis zahlt.",
          "Der Selbstbehalt je Ereignis, als Betrag in Euro.",
          "Die vom Händler gemeldete Fahrzeugzahl. Sie dient nur dem Vergleich.",
          "Gezählt gegen gemeldet. Ein Unterschied ist ein Anlass zur Rückfrage, keine Feststellung.",
        ],
        fr: [
          "Affaire nouvelle ou portefeuille existant. Seul l’existant compte comme voisin assuré, et les orages sur la carte n’incluent les affaires nouvelles qu’à la demande.",
          "La somme assurée déclarée. Elle ne sert d’exposition que s’il n’y a pas de comptage.",
          "La valeur par véhicule pour ce site. Elle remplace la moyenne du portefeuille.",
          "Le montant maximal que le contrat paie par événement.",
          "La franchise par événement, en euros.",
          "Le nombre de véhicules indiqué par le concessionnaire. Il sert seulement à comparer.",
          "Compté contre déclaré. Un écart est une raison de demander, pas un constat.",
        ],
      },
    },
  },
  {
    id: "exposure-and-sum-insured",
    title: { en: "Exposure, sum insured and declared vehicles", de: "Exposure, Versicherungssumme und gemeldete Fahrzeuge", fr: "Exposition, somme assurée et véhicules déclarés" },
    body: {
      en: [
        "The exposure is what stands on the lot. The sum insured is what the contract says. The app compares the two but never mixes them.",
        "If the counted value is more than 10 % above the sum insured, the app notes a possible under-insurance; if it is more than 10 % below, that the sum insured exceeds the count. Both rest on one image and an average value per vehicle. Ask the dealer before you conclude anything.",
        "The declared number of vehicles never changes the exposure or the EAL. If you trust it more than the count, enter it with “Correct count”.",
        "A percentage or a condition such as “10 %, at least €1,000” goes into “Deductible as stated”. It is kept as text and is not part of the net calculation. Enter an amount under “Deductible” if you want it to count.",
      ],
      de: [
        "Das Exposure ist, was auf dem Hof steht. Die Versicherungssumme ist, was im Vertrag steht. Die App vergleicht beide, vermischt sie aber nie.",
        "Liegt der gezählte Wert mehr als 10 % über der Versicherungssumme, weist die App auf eine mögliche Unterversicherung hin; liegt er mehr als 10 % darunter, darauf, dass die Versicherungssumme die Zählung übersteigt. Beides beruht auf einem Bild und einem Durchschnittswert je Fahrzeug. Frag beim Händler nach, bevor du etwas daraus schließt.",
        "Die gemeldete Fahrzeugzahl ändert weder Exposure noch EAL. Traust du ihr mehr als der Zählung, trag sie über „Zahl korrigieren“ ein.",
        "Ein Prozentsatz oder eine Bedingung wie „10 %, mind. 1.000 €“ gehört in „Selbstbehalt laut Angabe“. Das bleibt Text und geht nicht in die Netto-Rechnung ein. Soll der Selbstbehalt zählen, trag einen Betrag unter „Selbstbehalt“ ein.",
      ],
      fr: [
        "L’exposition est ce qui se trouve sur le terrain. La somme assurée est ce qui figure au contrat. L’application compare les deux mais ne les mélange jamais.",
        "Si la valeur comptée dépasse la somme assurée de plus de 10 %, l’application signale une sous-assurance possible ; si elle est inférieure de plus de 10 %, que la somme assurée dépasse le comptage. Les deux reposent sur une image et une valeur moyenne par véhicule. Interrogez le concessionnaire avant de conclure.",
        "Le nombre de véhicules déclaré ne change ni l’exposition ni l’EAL. Si vous lui faites plus confiance qu’au comptage, saisissez-le avec « Corriger le nombre ».",
        "Un pourcentage ou une condition comme « 10 %, au moins 1 000 € » va dans « Franchise selon indication ». Cela reste du texte et n’entre pas dans le calcul net. Pour qu’elle compte, saisissez un montant sous « Franchise ».",
      ],
    },
  },
  {
    id: "sources-tab",
    title: { en: "Tab “Sources & history”", de: "Reiter „Quellen & Verlauf“", fr: "Onglet « Sources & historique »" },
    body: {
      en: [
        "This tab is for the file: who changed what, and which data the result rests on.",
        "“Risk model confidence” gives one overall percentage and the version of the model. Exports call the same value [“Result confidence”](traceability#confidence). “Sources used” lists each source with its method; “fallback method” marks a source that stood in for a missing one. The limitations below name what the app could not check at this site.",
        "The change history lists corrections of counts and boundaries, contract data, your answers to site questions and the review status with time and initials. It cannot be edited. How to reproduce a figure later is described under [traceability](traceability).",
      ],
      de: [
        "Dieser Reiter ist für die Akte: wer was geändert hat und auf welchen Daten das Ergebnis beruht.",
        "„Sicherheit des Risikomodells“ nennt einen Gesamtwert in Prozent und die Version des Modells. In Exporten heißt derselbe Wert [„Konfidenz Ergebnis“](traceability#confidence). Die Liste der Quellen nennt zu jeder die Methode; „Ersatzverfahren“ kennzeichnet eine Quelle, die für eine fehlende eingesprungen ist. Die Einschränkungen darunter sagen, was die App an diesem Standort nicht prüfen konnte.",
        "Der Änderungsverlauf listet Korrekturen an Zahlen und Grenzen, Vertragsdaten, deine Antworten auf Standort-Fragen und den Prüfstatus mit Zeit und Kürzel. Er lässt sich nicht bearbeiten. Wie du eine Zahl später nachvollziehst, steht unter [Nachvollziehbarkeit](traceability).",
      ],
      fr: [
        "Cet onglet sert au dossier : qui a modifié quoi, et sur quelles données repose le résultat.",
        "« Confiance du modèle de risque » donne un pourcentage global et la version du modèle. Les exports nomment la même valeur [« Confiance résultat »](traceability#confidence). La liste des sources indique la méthode de chacune ; « méthode de repli » signale une source qui en remplace une autre. Les limites en dessous précisent ce que l’application n’a pas pu vérifier pour ce site.",
        "L’historique énumère les corrections de nombres et de limites, les données de contrat, vos réponses aux questions sur le site et le statut d’examen avec heure et initiales. Il ne peut pas être modifié. La page [traçabilité](traceability) explique comment retrouver un chiffre plus tard.",
      ],
    },
  },
  {
    id: "percentages",
    title: { en: "Which percentage means what?", de: "Welche Prozentzahl bedeutet was?", fr: "Quel pourcentage signifie quoi ?" },
    body: {
      en: ["A site can show several percentages at once. They answer different questions and cannot be compared with each other. None of them is the chance that hail will strike."],
      de: ["Ein Standort kann mehrere Prozentzahlen zugleich zeigen. Sie beantworten verschiedene Fragen und lassen sich nicht miteinander vergleichen. Keine davon ist die Wahrscheinlichkeit, dass es hagelt."],
      fr: ["Un site peut afficher plusieurs pourcentages à la fois. Ils répondent à des questions différentes et ne se comparent pas entre eux. Aucun n’est la probabilité qu’il grêle."],
    },
    table: {
      head: {
        en: ["Percentage", "Question it answers", "How to read it"],
        de: ["Prozentzahl", "Welche Frage sie beantwortet", "Wie du sie liest"],
        fr: ["Pourcentage", "La question à laquelle il répond", "Comment le lire"],
      },
      rows: {
        en: [
          ["Confidence at the boundary", "How well does the source support this outline?", "A rule value per method, reduced when something does not fit. Below 70 % the app asks you to check. It is not a measured hit rate."],
          ["Confidence of a vehicle", "How sure is the detection about one vehicle?", "Only for coloring the vehicles. Detections below the threshold are not counted."],
          ["Risk model confidence", "How solid is the data behind the whole result?", "Limited to 60 % as long as frequency and loss are not marked as calibrated, however well the lot is checked."],
          ["Loss scenario 15 %", "What if one storm caused damage of this share of the exposure?", "An assumption you set, not a probability."],
          ["x % of the sum insured", "How far do count and contract differ?", "A reason to ask the dealer beyond 10 %."],
          ["Underwriting capacity used", "How much of your threshold does the accumulation take up?", "Above 100 % the capacity is exhausted."],
          ["EAL ‰ of exposure", "How high is the hail EAL relative to the value?", "Per mille, for comparing sites of different size. Not a premium rate."],
        ],
        de: [
          ["Sicherheit an der Grenze", "Wie gut stützt die Quelle diesen Umriss?", "Ein Regelwert je Verfahren, der sinkt, wenn etwas nicht passt. Unter 70 % bittet die App um Prüfung. Es ist keine gemessene Trefferquote."],
          ["Sicherheit eines Fahrzeugs", "Wie sicher ist die Erkennung bei einem Fahrzeug?", "Nur für die Färbung der Fahrzeuge. Treffer unter der Erkennungsschwelle zählen nicht."],
          ["Sicherheit des Risikomodells", "Wie belastbar sind die Daten hinter dem Gesamtergebnis?", "Auf 60 % begrenzt, solange Häufigkeit und Schaden nicht als kalibriert markiert sind, egal wie gut das Gelände geprüft ist."],
          ["Schadenszenario 15 %", "Was, wenn ein Unwetter Schäden in Höhe dieses Anteils des Exposures anrichtet?", "Eine Annahme, die du festlegst, keine Wahrscheinlichkeit."],
          ["x % der Versicherungssumme", "Wie weit liegen Zählung und Vertrag auseinander?", "Ab 10 % Abweichung ein Anlass, beim Händler nachzufragen."],
          ["Belegte Zeichnungskapazität", "Wie viel deiner Schwelle nimmt die Kumulation ein?", "Über 100 % ist die Kapazität ausgeschöpft."],
          ["EAL ‰ Exposure", "Wie hoch ist die Hagel-EAL im Verhältnis zum Wert?", "In Promille, zum Vergleich verschieden großer Standorte. Kein Prämiensatz."],
        ],
        fr: [
          ["Confiance de la limite", "La source soutient-elle bien ce contour ?", "Une valeur fixée par méthode, réduite si quelque chose ne concorde pas. En dessous de 70 %, l’application demande une vérification. Ce n’est pas un taux de réussite mesuré."],
          ["Confiance d’un véhicule", "La détection est-elle sûre d’un véhicule ?", "Sert seulement à colorer les véhicules. Les détections sous le seuil ne comptent pas."],
          ["Confiance du modèle de risque", "Les données derrière le résultat global sont-elles solides ?", "Plafonnée à 60 % tant que fréquence et sinistre ne sont pas marqués comme calibrés, même si le terrain est bien vérifié."],
          ["Scénario de sinistre 15 %", "Et si un orage causait des dommages à hauteur de cette part de l’exposition ?", "Une hypothèse que vous fixez, pas une probabilité."],
          ["x % de la somme assurée", "De combien le comptage et le contrat diffèrent-ils ?", "Au-delà de 10 %, une raison d’interroger le concessionnaire."],
          ["Capacité de souscription utilisée", "Quelle part de votre seuil le cumul occupe-t-il ?", "Au-delà de 100 %, la capacité est épuisée."],
          ["EAL ‰ de l’exposition", "Quelle est l’EAL grêle par rapport à la valeur ?", "En pour mille, pour comparer des sites de tailles différentes. Pas un taux de prime."],
        ],
      },
    },
    more: { page: "glossary", label: { en: "Terms in the glossary", de: "Begriffe im Glossar", fr: "Termes dans le glossaire" } },
  },
  {
    id: "reanalyze",
    title: { en: "What “Reanalyze” does", de: "Was „Neu analysieren“ macht", fr: "Ce que fait « Réanalyser »" },
    body: {
      en: [
        "It fetches the current image, finds the outline again, counts again and computes the hail EAL again. One site usually takes 10 to 30 seconds.",
        "What you entered stays: a drawn or confirmed boundary, a corrected count, contract data, notes and the review status. Automatic values can change, for example when a newer image is available. The site may then appear in the review queue again.",
      ],
      de: [
        "Die App holt das aktuelle Bild, sucht den Umriss neu, zählt neu und berechnet die Hagel-EAL neu. Ein Standort dauert meist 10 bis 30 Sekunden.",
        "Was du eingegeben hast, bleibt: eine gezeichnete oder bestätigte Grenze, eine korrigierte Zahl, Vertragsdaten, Notizen und der Prüfstatus. Automatische Werte können sich ändern, etwa wenn es ein neueres Bild gibt. Der Standort kann dann wieder in der Prüfliste stehen.",
      ],
      fr: [
        "L’application récupère l’image actuelle, recherche à nouveau le contour, recompte et recalcule l’EAL grêle. Un site prend en général 10 à 30 secondes.",
        "Ce que vous avez saisi reste : une limite tracée ou confirmée, un nombre corrigé, les données de contrat, les notes et le statut d’examen. Les valeurs automatiques peuvent changer, par exemple si une image plus récente existe. Le site peut alors revenir dans la file de vérification.",
      ],
    },
  },
  {
    id: "relocate",
    title: { en: "Correct the address or position", de: "Adresse oder Position korrigieren", fr: "Corriger l’adresse ou la position" },
    figure: {
      shot: "relocate-site",
      caption: {
        en: "“Correct address or position…” under “More actions” (the three dots). The coordinates are an example.",
        de: "„Adresse oder Position korrigieren …“ unter „Weitere Aktionen“ (die drei Punkte). Die Koordinaten sind ein Beispiel.",
        fr: "« Corriger l’adresse ou la position… » sous « Autres actions » (les trois points). Les coordonnées sont un exemple.",
      },
      legend: {
        en: ["Search for an address or a business, or type coordinates such as 48.0201, 11.7060.", "The address as it appears in the app and the reports. Its postcode sets the hail zone and the hail EAL.", "Says before you click what stays and what starts again.", "Analyzes the site at the new place and only then saves the change."],
        de: ["Such nach einer Adresse oder einem Betrieb, oder gib Koordinaten ein, etwa 48.0201, 11.7060.", "Die Adresse, wie sie in App und Berichten steht. Ihre Postleitzahl bestimmt Hagelzone und Hagel-EAL.", "Sagt vor dem Klick, was bleibt und was neu beginnt.", "Analysiert den Standort am neuen Ort und speichert die Änderung erst danach."],
        fr: ["Recherchez une adresse ou une entreprise, ou saisissez des coordonnées, par exemple 48.0201, 11.7060.", "L’adresse telle qu’elle figure dans l’application et les rapports. Son code postal détermine la zone de grêle et l’EAL grêle.", "Indique avant le clic ce qui reste et ce qui repart de zéro.", "Analyse le site au nouvel endroit et n’enregistre la modification qu’ensuite."],
      },
    },
    body: {
      en: [
        "**Same lot:** if the new point lies inside the stored outline, a confirmed or drawn boundary, your own vehicle count and the image series stay.",
        "**Another lot:** if it lies outside, the boundary, the count, the image series with its hand counts, the AI answers and the AI commentary are discarded, because they show another place. This cannot be undone. Contract data, notes, the review decision, your answers and the history stay. Check your answers to the site questions afterwards.",
        "If you type coordinates more than 1 km away, the app clears the address: enter the right one, or leave it empty and the app looks up the postcode of the point where it can.",
        "If the analysis fails, for example without a connection, the site stays as it was. The change history records the old and the new place and the distance.",
      ],
      de: [
        "**Gleiches Gelände:** Liegt der neue Punkt in der gespeicherten Grenze, bleiben eine bestätigte oder gezeichnete Grenze, deine eigene Fahrzeugzahl und die Bildreihe erhalten.",
        "**Anderes Gelände:** Liegt er außerhalb, werden Grenze, Zählung, Bildreihe mit Handzählungen, KI-Antworten und KI-Kommentar verworfen, denn sie zeigen einen anderen Ort. Das lässt sich nicht rückgängig machen. Vertragsdaten, Notizen, Prüfentscheidung, deine Antworten und der Verlauf bleiben. Sieh deine Antworten auf die Standort-Fragen danach noch einmal durch.",
        "Gibst du Koordinaten ein, die mehr als 1 km entfernt liegen, leert die App das Adressfeld: Trag die richtige Adresse ein, oder lass es leer, dann ermittelt die App die Postleitzahl des Punktes, wo sie kann.",
        "Schlägt die Analyse fehl, etwa ohne Verbindung, bleibt der Standort, wie er war. Der Änderungsverlauf hält alten und neuen Ort und die Entfernung fest.",
      ],
      fr: [
        "**Même terrain :** si le nouveau point se trouve dans la limite enregistrée, une limite confirmée ou tracée, votre propre nombre de véhicules et la série d’images sont conservés.",
        "**Autre terrain :** s’il est en dehors, la limite, le comptage, la série d’images avec ses comptages manuels, les réponses et le commentaire de l’IA sont supprimés, car ils montrent un autre endroit. C’est irréversible. Les données de contrat, les notes, la décision, vos réponses et l’historique restent. Relisez ensuite vos réponses aux questions sur le site.",
        "Si vous saisissez des coordonnées à plus de 1 km, l’application vide l’adresse : saisissez la bonne, ou laissez le champ vide et l’application détermine le code postal du point lorsqu’elle le peut.",
        "Si l’analyse échoue, par exemple sans connexion, le site reste tel quel. L’historique des modifications enregistre l’ancien et le nouvel endroit ainsi que la distance.",
      ],
    },
  },
];

export const SITE_DETAIL_PAGE = sectionsPage(SECTIONS);
