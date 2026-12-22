import { type Section, sectionsPage } from "@/components/docs-guide";

/**
 * Real problems as questions: what it means and what to do. In the order in
 * which they occur: import, analysis, count, outline, figures, map, data.
 */

const SECTIONS: Section[] = [
  {
    id: "address-not-found",
    title: { en: "“Address not found”: what now?", de: "„Adresse nicht gefunden“: was nun?", fr: "« Adresse introuvable » : que faire ?" },
    body: {
      en: [
        "The address search does not know the address as it is written. The row is kept but has no place on the map and enters no sum.",
        "Before the import, choose the pencil in the preview row and correct the address, or accept a “Suggested correction”. After the import you find the row above the location list under “n rows not on the map yet”. It cannot be edited there, see [add or delete a site](map#add-and-delete).",
      ],
      de: [
        "Die Adresssuche kennt die Adresse in dieser Schreibweise nicht. Die Zeile bleibt erhalten, hat aber keinen Platz auf der Karte und geht in keine Summe ein.",
        "Vor dem Import klickst du in der Vorschau auf den Stift der Zeile und korrigierst die Adresse, oder du nimmst einen „Korrekturvorschlag“ an. Nach dem Import steht die Zeile über der Standortliste unter „n Zeilen noch nicht auf der Karte“. Ändern lässt sie sich dort nicht, siehe [Standort hinzufügen oder löschen](map#add-and-delete).",
      ],
      fr: [
        "La recherche d’adresses ne connaît pas l’adresse telle qu’elle est écrite. La ligne est conservée, mais elle n’a pas de place sur la carte et n’entre dans aucune somme.",
        "Avant l’import, cliquez sur le crayon de la ligne dans l’aperçu et corrigez l’adresse, ou acceptez une « Correction proposée ». Après l’import, la ligne figure au-dessus de la liste des sites : « n lignes pas encore sur la carte ». Elle ne s’y modifie pas, voir [ajouter ou supprimer un site](map#add-and-delete).",
      ],
    },
    list: {
      en: [
        "Write street, house number, postcode and town in full. Leave out additions such as “rear building” or a company name.",
        "A post-office box names no site. Ask for the address of the lot.",
        "For a new street or an industrial area, enter latitude and longitude instead, see [columns](import-format#columns).",
        "If nothing is found at all, check the internet connection.",
      ],
      de: [
        "Schreib Straße, Hausnummer, Postleitzahl und Ort aus. Lass Zusätze wie „Hinterhaus“ oder den Firmennamen weg.",
        "Ein Postfach nennt keinen Standort. Frag nach der Adresse des Geländes.",
        "Bei einer neuen Straße oder einem Gewerbegebiet gib stattdessen Breiten- und Längengrad an, siehe [Spalten](import-format#columns).",
        "Wird gar nichts gefunden, prüf die Internetverbindung.",
      ],
      fr: [
        "Écrivez la rue, le numéro, le code postal et la ville en entier. Omettez les ajouts comme « bâtiment arrière » ou le nom de l’entreprise.",
        "Une boîte postale ne désigne aucun site. Demandez l’adresse du terrain.",
        "Pour une rue nouvelle ou une zone d’activité, indiquez plutôt la latitude et la longitude, voir [colonnes](import-format#columns).",
        "Si rien n’est trouvé du tout, vérifiez la connexion internet.",
      ],
    },
  },
  {
    id: "only-street-found",
    title: { en: "Only the street was found. Is that enough?", de: "Nur die Straße wurde gefunden. Reicht das?", fr: "Seule la rue a été trouvée. Est-ce suffisant ?" },
    body: {
      en: [
        "Not for a count you can rely on. The site is placed roughly somewhere on the street, so the app may outline the neighbor’s lot.",
        "Correct the house number or enter coordinates. If you keep the row, check its boundary first and pick the right parcels on the map, see [confirm or correct](boundaries#confirm-or-correct). The message “Found in postcode A instead of B” needs the same care: it can be the same street in another town.",
      ],
      de: [
        "Für eine verlässliche Zählung nicht. Der Standort liegt dann ungefähr irgendwo an der Straße, und die App umreißt womöglich das Gelände des Nachbarn.",
        "Korrigiere die Hausnummer oder gib Koordinaten an. Behältst du die Zeile, prüf zuerst die Grenze und wähle auf der Karte die richtigen Flurstücke, siehe [bestätigen oder korrigieren](boundaries#confirm-or-correct). Die Meldung „Gefunden in PLZ A statt B“ verlangt dieselbe Vorsicht: Es kann die gleichnamige Straße in einem anderen Ort sein.",
      ],
      fr: [
        "Pas pour un comptage fiable. Le site est alors placé approximativement dans la rue, et l’application risque de délimiter le terrain du voisin.",
        "Corrigez le numéro ou indiquez des coordonnées. Si vous gardez la ligne, vérifiez d’abord la limite et choisissez les bonnes parcelles sur la carte, voir [confirmer ou corriger](boundaries#confirm-or-correct). Le message « Trouvé dans le code postal A au lieu de B » demande la même prudence : il peut s’agir d’une rue du même nom dans une autre ville.",
      ],
    },
  },
  {
    id: "import-disabled",
    title: { en: "Why is the import button gray?", de: "Warum ist der Import-Knopf grau?", fr: "Pourquoi le bouton d’import est-il grisé ?" },
    body: {
      en: ["The dialog names the reason. There are four:"],
      de: ["Der Dialog nennt den Grund. Es gibt vier:"],
      fr: ["La fenêtre indique la raison. Il y en a quatre :"],
    },
    table: {
      head: { en: ["Message", "What to do"], de: ["Meldung", "Was tun"], fr: ["Message", "Que faire"] },
      rows: {
        en: [
          ["Wait until the running analysis has finished.", "Wait, or stop the analysis on the map. Finished sites are kept."],
          ["No row can be placed on the map", "The app found no address and no coordinates. Assign the column under “Detected columns”."],
          ["Tick at least one row in the preview.", "Select the rows you want to import."],
          ["Choose the business type above", "Say whether the file holds existing or new business."],
        ],
        de: [
          ["Erst nach Abschluss der laufenden Analyse möglich.", "Warten oder die Analyse auf der Karte stoppen. Fertige Standorte bleiben."],
          ["Keine Zeile lässt sich verorten", "Die App hat weder Adresse noch Koordinaten gefunden. Ordne die Spalte unter „Erkannte Spalten“ zu."],
          ["Mindestens eine Zeile in der Vorschau auswählen.", "Die gewünschten Zeilen ankreuzen."],
          ["Oben die Geschäftsart wählen", "Angeben, ob die Datei Bestands- oder Neugeschäft enthält."],
        ],
        fr: [
          ["Veuillez attendre la fin de l’analyse en cours.", "Attendez, ou arrêtez l’analyse sur la carte. Les sites terminés sont conservés."],
          ["Aucune ligne ne peut être placée", "L’application n’a trouvé ni adresse ni coordonnées. Attribuez la colonne sous « Colonnes détectées »."],
          ["Cochez au moins une ligne dans l’aperçu.", "Cochez les lignes à importer."],
          ["Choisissez le type d’affaire ci-dessus", "Indiquez si le fichier contient du portefeuille existant ou des affaires nouvelles."],
        ],
      },
    },
    more: { page: "import-format", label: { en: "The import dialog", de: "Der Import-Dialog", fr: "La fenêtre d’import" } },
  },
  {
    id: "analysis-slow",
    title: { en: "The analysis is slow, stuck or failed", de: "Die Analyse ist langsam, hängt oder ist fehlgeschlagen", fr: "L’analyse est lente, bloquée ou a échoué" },
    body: {
      en: [
        "One site usually takes 10 to 30 seconds, because the app loads images and cadastre data from public servers. For a large portfolio this means minutes to hours. You can keep working; the analysis runs in the background.",
      ],
      de: [
        "Ein Standort braucht meist 10 bis 30 Sekunden, weil die App Bilder und Katasterdaten von öffentlichen Servern lädt. Bei einem großen Portfolio sind das Minuten bis Stunden. Du kannst weiterarbeiten; die Analyse läuft im Hintergrund.",
      ],
      fr: [
        "Un site prend en général 10 à 30 secondes, car l’application charge des images et des données cadastrales depuis des serveurs publics. Pour un grand portefeuille, cela va de quelques minutes à quelques heures. Vous pouvez continuer à travailler ; l’analyse tourne en arrière-plan.",
      ],
    },
    list: {
      en: [
        "A remaining time appears after three finished sites. It is a rough range.",
        "“Stop analysis” ends the run and keeps every finished site. “Continue analysis” picks up the rest later, also after you closed the app.",
        "“n locations could not be analyzed”: choose “Try again”. If a public service did not answer, a second attempt often works.",
        "If the same site fails repeatedly, check its address and boundary. If all fail, check the connection or ask your IT whether a firewall blocks the services, see [IT rollout](it-admin).",
        "Let the computer stay awake and plugged in for long runs.",
      ],
      de: [
        "Eine Restzeit erscheint nach drei fertigen Standorten. Sie ist eine grobe Spanne.",
        "„Analyse stoppen“ beendet den Lauf und behält jeden fertigen Standort. „Analyse fortsetzen“ nimmt den Rest später wieder auf, auch nachdem du die App geschlossen hast.",
        "„n Standorte konnten nicht analysiert werden“: Wähle „Erneut versuchen“. Hat ein öffentlicher Dienst nicht geantwortet, klappt der zweite Versuch oft.",
        "Scheitert derselbe Standort wiederholt, prüf Adresse und Grenze. Scheitern alle, prüf die Verbindung oder frag die IT, ob eine Firewall die Dienste sperrt, siehe [IT-Rollout](it-admin).",
        "Lass den Computer bei langen Läufen wach und am Strom.",
      ],
      fr: [
        "Un temps restant apparaît après trois sites terminés. C’est une fourchette approximative.",
        "« Arrêter l'analyse » met fin à l’exécution et garde chaque site terminé. « Poursuivre l'analyse » reprend le reste plus tard, même après la fermeture de l’application.",
        "« n sites n'ont pas pu être analysés » : choisissez « Réessayer ». Si un service public n’a pas répondu, la deuxième tentative suffit souvent.",
        "Si le même site échoue à chaque fois, vérifiez l’adresse et la limite. Si tous échouent, vérifiez la connexion ou demandez à l’informatique si un pare-feu bloque les services, voir [déploiement informatique](it-admin).",
        "Pour les longues exécutions, laissez l’ordinateur allumé et branché.",
      ],
    },
  },
  {
    id: "zero-vehicles",
    title: { en: "Why does a site show 0 vehicles?", de: "Warum zeigt ein Standort 0 Fahrzeuge?", fr: "Pourquoi un site affiche-t-il 0 véhicule ?" },
    body: {
      en: [
        "The app searched an image and found no vehicle inside the outline. Usually the outline is wrong, not the lot empty.",
        "Without vehicles there is no hail EAL. Leave the 0 only if the lot really is empty.",
      ],
      de: [
        "Die App hat ein Bild ausgewertet und innerhalb des Umrisses kein Fahrzeug gefunden. Meist ist der Umriss falsch, nicht der Hof leer.",
        "Ohne Fahrzeuge gibt es keine Hagel-EAL. Lass die 0 nur stehen, wenn der Hof wirklich leer ist.",
      ],
      fr: [
        "L’application a examiné une image et n’a trouvé aucun véhicule dans le contour. Le plus souvent, c’est le contour qui est faux, pas le terrain qui est vide.",
        "Sans véhicule, il n’y a pas d’EAL grêle. Ne gardez le 0 que si le terrain est vraiment vide.",
      ],
    },
    list: {
      en: [
        "Does the outline cover the lot with the cars? If not, [correct it](boundaries#confirm-or-correct).",
        "Was the dealer already there when the image was taken? Compare the date and other images.",
        "Do the vehicles stand in a hall, a parking deck or under a roof? They cannot be seen from above. [Enter the count](site-detail#correct-count).",
      ],
      de: [
        "Deckt der Umriss den Hof mit den Autos ab? Wenn nicht, [korrigiere ihn](boundaries#confirm-or-correct).",
        "Gab es den Händler zur Zeit der Aufnahme schon? Vergleiche Datum und andere Bilder.",
        "Stehen die Fahrzeuge in einer Halle, im Parkhaus oder unter einem Dach? Von oben sind sie nicht zu sehen. [Trag die Zahl ein](site-detail#correct-count).",
      ],
      fr: [
        "Le contour couvre-t-il le terrain avec les voitures ? Sinon, [corrigez-le](boundaries#confirm-or-correct).",
        "Le concessionnaire était-il déjà là à la date de l’image ? Comparez la date et d’autres images.",
        "Les véhicules sont-ils dans un hall, un parking à étages ou sous un toit ? Ils sont invisibles d’en haut. [Saisissez le nombre](site-detail#correct-count).",
      ],
    },
  },
  {
    id: "image-unavailable",
    title: { en: "“Not counted, image unavailable”", de: "„Nicht gezählt, Luftbild nicht verfügbar“", fr: "« Non compté, image indisponible »" },
    body: {
      en: [
        "No aerial image could be loaded, so nothing was counted. This is not a count of 0, and the site is missing from the hail EAL.",
        "“Reanalyze” the site a little later. If several sites are affected, the image service was probably down: “Reanalyze n locations without an image” on the map repeats them all at once. If it keeps failing, set the imagery source back to “Automatic”, see [aerial imagery](imagery#automatic), or enter a count.",
      ],
      de: [
        "Kein Luftbild ließ sich laden, also wurde nichts gezählt. Das ist keine Zählung von 0, und der Standort fehlt in der Hagel-EAL.",
        "Analysiere den Standort etwas später neu. Sind mehrere betroffen, war wahrscheinlich der Bilddienst gestört: „n Standorte ohne Bild neu analysieren“ auf der Karte wiederholt alle auf einmal. Klappt es weiter nicht, stell die Luftbildquelle zurück auf „Automatisch“, siehe [Luftbilder](imagery#automatic), oder trag eine Zahl ein.",
      ],
      fr: [
        "Aucune image aérienne n’a pu être chargée, rien n’a donc été compté. Ce n’est pas un comptage de 0, et le site manque dans l’EAL grêle.",
        "Réanalysez le site un peu plus tard. Si plusieurs sites sont concernés, le service d’images était sans doute en panne : « Réanalyser n sites sans image » sur la carte les relance tous en une fois. Si l’échec persiste, remettez la source d’imagerie sur « Automatique », voir [imagerie aérienne](imagery#automatic), ou saisissez un nombre.",
      ],
    },
  },
  {
    id: "wrong-count",
    title: { en: "The count is obviously wrong", de: "Die Zahl ist offensichtlich falsch", fr: "Le nombre est manifestement faux" },
    body: {
      en: ["Go through these questions in order and stop at the first “no”. Do not start with a manual number: it hides the cause."],
      de: ["Geh diese Fragen der Reihe nach durch und halte beim ersten „Nein“ an. Fang nicht mit einer eigenen Zahl an, sie verdeckt die Ursache."],
      fr: ["Parcourez ces questions dans l’ordre et arrêtez-vous au premier « non ». Ne commencez pas par un nombre manuel : il masque la cause."],
    },
    table: {
      head: {
        en: ["Question", "If not"],
        de: ["Frage", "Wenn nicht"],
        fr: ["Question", "Sinon"],
      },
      rows: {
        en: [
          ["1. Does the outline match the lot?", "[Correct the boundary](boundaries#confirm-or-correct). “Save & recount vehicles” counts again."],
          ["2. Is the image recent and sharp?", "Show another image on the map and choose “Recount vehicles”, see [base map and image date](map#base-map)."],
          ["3. Are nearly all vehicles right?", "“Layers” → “Edit” → “Review vehicles”: click to add or remove, then “Save review”."],
          ["4. Can every vehicle be seen from above?", "[Enter your own count](site-detail#correct-count) and note where it comes from."],
          ["5. Is the count right at the other sites?", "Check the detection threshold with “Check threshold”. It changes the count of all sites, so test it on several first."],
        ],
        de: [
          ["1. Passt der Umriss zum Gelände?", "[Grenze korrigieren](boundaries#confirm-or-correct). „Speichern & Fahrzeuge neu zählen“ zählt neu."],
          ["2. Ist das Bild aktuell und scharf?", "Auf der Karte ein anderes Bild zeigen und „Fahrzeuge neu zählen“ wählen, siehe [Basiskarte und Bildstand](map#base-map)."],
          ["3. Stimmen fast alle Fahrzeuge?", "„Ebenen“ → „Bearbeiten“ → „Fahrzeuge prüfen“: per Klick ergänzen oder entfernen, dann „Prüfung speichern“."],
          ["4. Sind alle Fahrzeuge von oben zu sehen?", "[Eigene Zahl eintragen](site-detail#correct-count) und die Herkunft notieren."],
          ["5. Stimmt die Zahl an den übrigen Standorten?", "Mit „Erkennungsschwelle prüfen“ die Schwelle ansehen. Sie wirkt auf alle Standorte, teste sie also erst an mehreren."],
        ],
        fr: [
          ["1. Le contour correspond-il au terrain ?", "[Corrigez la limite](boundaries#confirm-or-correct). « Enregistrer et recompter » relance le comptage."],
          ["2. L’image est-elle récente et nette ?", "Affichez une autre image sur la carte et choisissez « Recompter les véhicules », voir [fond de carte et version de l’image](map#base-map)."],
          ["3. Les véhicules sont-ils presque tous justes ?", "« Couches » → « Modifier » → « Vérifier les véhicules » : cliquez pour ajouter ou retirer, puis « Enregistrer la vérification »."],
          ["4. Tous les véhicules sont-ils visibles d’en haut ?", "[Saisissez votre propre nombre](site-detail#correct-count) et notez son origine."],
          ["5. Le nombre est-il juste sur les autres sites ?", "Examinez le seuil avec « Vérifier le seuil ». Il agit sur tous les sites ; testez-le d’abord sur plusieurs."],
        ],
      },
    },
  },
  {
    id: "no-outline",
    title: { en: "The outline is a circle or covers the wrong plot", de: "Die Grenze ist ein Kreis oder liegt auf dem falschen Grundstück", fr: "Le contour est un cercle ou couvre la mauvaise parcelle" },
    body: {
      en: [
        "A circle means that no source knew the lot. It has a fixed radius around the address point and says nothing about the real plot. Its count includes neighbors or misses part of the lot.",
        "Open “Edit boundaries” on the map. With “Parcels” you click the parcels of the dealer; with “Address” you add a second address; with “Points” you draw freely. If the marker itself is on the wrong plot, it cannot be moved: add the site again with the right address and delete the old one.",
      ],
      de: [
        "Ein Kreis heißt, dass keine Quelle das Gelände kannte. Er hat einen festen Radius um den Adresspunkt und sagt nichts über das echte Grundstück. Die Zählung darin erfasst Nachbarn oder lässt einen Teil des Hofs aus.",
        "Öffne auf der Karte „Grenzen bearbeiten“. Mit „Flurstücke“ klickst du die Flurstücke des Händlers an, mit „Adresse“ ergänzt du eine zweite Adresse, mit „Punkte“ zeichnest du frei. Liegt schon der Marker auf dem falschen Grundstück, lässt er sich nicht verschieben: Leg den Standort mit der richtigen Adresse neu an und lösche den alten.",
      ],
      fr: [
        "Un cercle signifie qu’aucune source ne connaissait le terrain. Son rayon est fixe autour du point d’adresse et ne dit rien de la vraie parcelle. Le comptage y inclut des voisins ou manque une partie du terrain.",
        "Ouvrez « Modifier les limites » sur la carte. Avec « Parcelles », vous cliquez les parcelles du concessionnaire ; avec « Adresse », vous ajoutez une deuxième adresse ; avec « Points », vous tracez librement. Si le marqueur lui-même est sur la mauvaise parcelle, il ne se déplace pas : ajoutez à nouveau le site avec la bonne adresse et supprimez l’ancien.",
      ],
    },
    more: { page: "boundaries", label: { en: "Lot boundaries", de: "Grundstücksgrenzen", fr: "Limites de terrain" } },
  },
  {
    id: "eal-vs-zone",
    title: { en: "The hail EAL seems too high or too low for the zone", de: "Die Hagel-EAL wirkt zu hoch oder zu niedrig für die Zone", fr: "L’EAL grêle semble trop élevée ou trop basse pour la zone" },
    body: {
      en: [
        "The zone alone does not set the EAL. The number of vehicles multiplies it, and the damage frequency comes from the postcode, which can lie above or below the average of its zone.",
        "Compare the three factors on the tab “Risk” with those of a similar site. To compare sites of different size, use the column “EAL ‰ of exposure” on the [dashboard](dashboard#table-columns).",
        "The frequency and loss values are the app’s defaults. Their data source is not documented, and they are not calibrated with your claims. Use the EAL to order and compare sites, not as a price, see [calibration](hail-model#calibration).",
      ],
      de: [
        "Die Zone allein bestimmt die EAL nicht. Die Zahl der Fahrzeuge vervielfacht sie, und die Schadenhäufigkeit kommt aus der Postleitzahl, die über oder unter dem Durchschnitt ihrer Zone liegen kann.",
        "Vergleiche die drei Faktoren im Reiter „Risiko“ mit denen eines ähnlichen Standorts. Für verschieden große Standorte nimm die Spalte „EAL ‰ Exposure“ im [Dashboard](dashboard#table-columns).",
        "Häufigkeit und Schaden sind Standardwerte der App. Ihre Datenquelle ist nicht dokumentiert, und sie sind nicht an euren Schäden kalibriert. Nutze die EAL zum Ordnen und Vergleichen, nicht als Preis, siehe [Kalibrierung](hail-model#calibration).",
      ],
      fr: [
        "La zone seule ne détermine pas l’EAL. Le nombre de véhicules la multiplie, et la fréquence des dommages vient du code postal, qui peut se situer au-dessus ou en dessous de la moyenne de sa zone.",
        "Comparez les trois facteurs de l’onglet « Risque » avec ceux d’un site semblable. Pour des sites de tailles différentes, utilisez la colonne « EAL ‰ de l'exposition » du [tableau de bord](dashboard#table-columns).",
        "La fréquence et le sinistre sont des valeurs par défaut de l’application. Leur source n’est pas documentée et elles ne sont pas calibrées sur vos sinistres. Utilisez l’EAL pour classer et comparer, pas comme un prix, voir [calibration](hail-model#calibration).",
      ],
    },
  },
  {
    id: "net-equals-gross",
    title: { en: "Why is net the same as gross?", de: "Warum ist netto gleich brutto?", fr: "Pourquoi le net est-il égal au brut ?" },
    body: {
      en: [
        "No deductible and no maximum indemnity is entered as an amount in euros. A deductible such as “10 %, at least €1,000” is kept as text under “Deductible as stated”, and the app does not calculate with it.",
        "Enter an amount under “Deductible” or “Maximum indemnity” in the tab “Contract & notes”. Net then follows at once. A small deductible may still change little, because it is taken off once per event, not per vehicle. More under [net of deductible and maximum indemnity](hail-model#net).",
      ],
      de: [
        "Weder Selbstbehalt noch Höchstentschädigung ist als Betrag in Euro erfasst. Ein Selbstbehalt wie „10 %, mind. 1.000 €“ bleibt als Text unter „Selbstbehalt laut Angabe“ stehen, und damit rechnet die App nicht.",
        "Trag im Reiter „Vertrag & Notizen“ einen Betrag unter „Selbstbehalt“ oder „Höchstentschädigung“ ein. Netto zieht dann sofort nach. Ein kleiner Selbstbehalt ändert trotzdem wenig, weil er einmal je Ereignis abgezogen wird, nicht je Fahrzeug. Mehr unter [Netto nach Selbstbehalt und Höchstentschädigung](hail-model#net).",
      ],
      fr: [
        "Ni franchise ni indemnité maximale n’est saisie sous forme de montant en euros. Une franchise comme « 10 %, au moins 1 000 € » reste du texte sous « Franchise selon indication », et l’application ne calcule pas avec elle.",
        "Saisissez un montant sous « Franchise » ou « Indemnité maximale » dans l’onglet « Contrat & notes ». Le net suit aussitôt. Une petite franchise change parfois peu, car elle est déduite une fois par événement, pas par véhicule. Plus de détails sous [net de franchise et d’indemnité maximale](hail-model#net).",
      ],
    },
  },
  {
    id: "old-image",
    title: { en: "The aerial image is several years old", de: "Das Luftbild ist mehrere Jahre alt", fr: "L’image aérienne a plusieurs années" },
    body: {
      en: [
        "The federal states fly their areas every few years, so a sharp image is often two or three years old. The app flags images from two years on. It takes a sharper, older image over a newer one that is too coarse to count vehicles.",
        "Ask yourself whether the lot has changed: an extension, a new building, a new owner. If not, the count remains a usable snapshot. “Changes since analysis” on the dashboard looks for newer images. If you know the present number, [enter it](site-detail#correct-count).",
      ],
      de: [
        "Die Bundesländer befliegen ihre Gebiete alle paar Jahre, ein scharfes Bild ist deshalb oft zwei oder drei Jahre alt. Die App weist ab zwei Jahren darauf hin. Ein schärferes, älteres Bild zieht sie einem neueren vor, das zum Zählen zu grob ist.",
        "Frag dich, ob sich das Gelände verändert hat: Erweiterung, Neubau, neuer Betreiber. Wenn nicht, bleibt die Zählung eine brauchbare Momentaufnahme. „Änderungen seit der Analyse“ im Dashboard sucht nach neueren Bildern. Kennst du die heutige Zahl, [trag sie ein](site-detail#correct-count).",
      ],
      fr: [
        "Les Länder survolent leur territoire toutes les quelques années ; une image nette a donc souvent deux ou trois ans. L’application le signale à partir de deux ans. Elle préfère une image plus ancienne mais nette à une image récente trop grossière pour compter.",
        "Demandez-vous si le terrain a changé : extension, nouveau bâtiment, nouvel exploitant. Sinon, le comptage reste un instantané utilisable. « Changements depuis l’analyse » dans le tableau de bord cherche des images plus récentes. Si vous connaissez le nombre actuel, [saisissez-le](site-detail#correct-count).",
      ],
    },
    more: { page: "imagery", label: { en: "Aerial imagery", de: "Luftbilder", fr: "Imagerie aérienne" } },
  },
  {
    id: "gray-map",
    title: { en: "The map stays gray", de: "Die Karte bleibt grau", fr: "La carte reste grise" },
    body: {
      en: ["The map tiles cannot be loaded. Your data and all figures are not affected."],
      de: ["Die Kartenkacheln lassen sich nicht laden. Deine Daten und alle Zahlen sind davon nicht betroffen."],
      fr: ["Les tuiles de la carte ne peuvent pas être chargées. Vos données et tous les chiffres ne sont pas touchés."],
    },
    list: {
      en: [
        "Choose another base map under “Layers” → “Basemap”. If that one appears, only one service is down.",
        "Zoom out by one or two levels: some images do not exist at the highest zoom.",
        "If every base map stays gray, check the connection. In a company network, a firewall or proxy may block the map servers, see [IT rollout](it-admin).",
        "If you use your own imagery service, check its address under [settings](settings#imagery).",
      ],
      de: [
        "Wähle unter „Ebenen“ → „Basiskarte“ eine andere Karte. Erscheint sie, ist nur ein Dienst gestört.",
        "Zoome ein oder zwei Stufen heraus: Manche Bilder gibt es in der höchsten Stufe nicht.",
        "Bleiben alle Basiskarten grau, prüf die Verbindung. Im Firmennetz kann eine Firewall oder ein Proxy die Kartenserver sperren, siehe [IT-Rollout](it-admin).",
        "Nutzt du einen eigenen Bilddienst, prüf seine Adresse in den [Einstellungen](settings#imagery).",
      ],
      fr: [
        "Choisissez un autre fond sous « Couches » → « Fond de carte ». S’il apparaît, un seul service est en panne.",
        "Dézoomez d’un ou deux niveaux : certaines images n’existent pas au zoom maximal.",
        "Si tous les fonds restent gris, vérifiez la connexion. Dans un réseau d’entreprise, un pare-feu ou un proxy peut bloquer les serveurs, voir [déploiement informatique](it-admin).",
        "Si vous utilisez votre propre service d’imagerie, vérifiez son adresse dans les [réglages](settings#imagery).",
      ],
    },
  },
  {
    id: "offline",
    title: { en: "What works without an internet connection?", de: "Was geht ohne Internet?", fr: "Que peut-on faire sans connexion internet ?" },
    body: {
      en: ["The header shows “Offline – using cached data”. The portfolio is on your computer, so everything already analyzed stays available."],
      de: ["Oben steht „Offline – Daten aus dem Zwischenspeicher“. Das Portfolio liegt auf deinem Computer, also bleibt alles schon Analysierte verfügbar."],
      fr: ["L’en-tête indique « Hors ligne – données en cache ». Le portefeuille est sur votre ordinateur : tout ce qui est déjà analysé reste disponible."],
    },
    table: {
      head: {
        en: ["Works", "Needs a connection"],
        de: ["Geht", "Braucht eine Verbindung"],
        fr: ["Fonctionne", "Demande une connexion"],
      },
      rows: {
        en: [
          ["Open portfolios, sites and the dashboard", "Find new addresses"],
          ["Change parameters, contract data, status and notes", "Analyze or reanalyze sites"],
          ["Enter a vehicle count by hand", "Load aerial images and map areas not seen before"],
          ["Create reports and exports", "Radar data, newer images, cloud AI, updates"],
        ],
        de: [
          ["Portfolios, Standorte und Dashboard öffnen", "Neue Adressen finden"],
          ["Parameter, Vertragsdaten, Status und Notizen ändern", "Standorte analysieren oder neu analysieren"],
          ["Eine Fahrzeugzahl von Hand eintragen", "Luftbilder und noch nicht gesehene Kartenbereiche laden"],
          ["Berichte und Exporte erstellen", "Radardaten, neuere Bilder, Cloud-KI, Updates"],
        ],
        fr: [
          ["Ouvrir portefeuilles, sites et tableau de bord", "Trouver de nouvelles adresses"],
          ["Modifier paramètres, contrat, statut et notes", "Analyser ou réanalyser des sites"],
          ["Saisir un nombre de véhicules à la main", "Charger des images aériennes et des zones de carte jamais vues"],
          ["Créer des rapports et des exports", "Données radar, images plus récentes, IA dans le cloud, mises à jour"],
        ],
      },
    },
    after: {
      en: ["In a report made offline, map pictures may be missing if they were not loaded before."],
      de: ["In einem offline erstellten Bericht können Kartenbilder fehlen, wenn sie vorher nicht geladen waren."],
      fr: ["Dans un rapport créé hors ligne, des images de carte peuvent manquer si elles n’avaient pas été chargées auparavant."],
    },
  },
  {
    id: "deleted-by-mistake",
    title: { en: "I deleted a site or portfolio by mistake", de: "Ich habe einen Standort oder ein Portfolio versehentlich gelöscht", fr: "J’ai supprimé un site ou un portefeuille par erreur" },
    body: {
      en: ["Deleting cannot be undone inside the app. These are the ways back, the gentlest first:"],
      de: ["Löschen lässt sich in der App nicht zurücknehmen. Das sind die Wege zurück, der schonendste zuerst:"],
      fr: ["Une suppression ne peut pas être annulée dans l’application. Voici les moyens de revenir en arrière, du plus doux au plus radical :"],
    },
    list: {
      en: [
        "A snapshot made with “Save snapshot” holds the earlier state as its own portfolio.",
        "A `.drm` file from an earlier export: “Open saved portfolio (.drm)…”, then merge or open it as new.",
        "The original file: import it again. The analysis runs again, but your corrections and notes are lost.",
        "A [backup](settings#backup): it replaces all portfolios with the state of that day. Everything newer is gone from the app; a copy of the present database is kept.",
      ],
      de: [
        "Ein mit „Stand speichern“ angelegter Stand enthält den früheren Zustand als eigenes Portfolio.",
        "Eine `.drm`-Datei aus einem früheren Export: „Gespeichertes Portfolio öffnen (.drm)…“, dann zusammenführen oder als neues öffnen.",
        "Die ursprüngliche Datei: noch einmal importieren. Die Analyse läuft neu, deine Korrekturen und Notizen sind aber verloren.",
        "Eine [Datensicherung](settings#backup): Sie ersetzt alle Portfolios durch den Stand jenes Tages. Alles Neuere ist dann aus der App verschwunden; von der jetzigen Datenbank bleibt eine Kopie.",
      ],
      fr: [
        "Un état créé avec « Enregistrer l’état » contient la situation antérieure sous forme de portefeuille distinct.",
        "Un fichier `.drm` d’un export antérieur : « Ouvrir un portefeuille enregistré (.drm)… », puis fusionnez-le ou ouvrez-le comme nouveau.",
        "Le fichier d’origine : importez-le à nouveau. L’analyse recommence, mais vos corrections et vos notes sont perdues.",
        "Une [sauvegarde](settings#backup) : elle remplace tous les portefeuilles par l’état de ce jour-là. Tout ce qui est plus récent disparaît de l’application ; une copie de la base actuelle est conservée.",
      ],
    },
  },
  {
    id: "model-missing",
    title: { en: "“No detection model installed”", de: "„Kein Erkennungsmodell installiert“", fr: "« Aucun modèle de détection installé »" },
    body: {
      en: [
        "Without the model the app cannot count. It then estimates vehicles from the lot area, marks them with ≈ and shows no hail EAL.",
        "Install the model once in the settings, see [vehicle detection](detection-model). Then reanalyze the sites that were imported before. If the download is blocked, your IT can provide the model, see [IT rollout](it-admin).",
      ],
      de: [
        "Ohne das Modell kann die App nicht zählen. Sie schätzt die Fahrzeuge dann aus der Fläche, markiert sie mit ≈ und zeigt keine Hagel-EAL.",
        "Installiere das Modell einmal in den Einstellungen, siehe [Fahrzeugerkennung](detection-model). Analysiere danach die vorher importierten Standorte neu. Ist der Download gesperrt, kann die IT das Modell bereitstellen, siehe [IT-Rollout](it-admin).",
      ],
      fr: [
        "Sans le modèle, l’application ne peut pas compter. Elle estime alors les véhicules d’après la surface, les marque ≈ et n’affiche pas d’EAL grêle.",
        "Installez le modèle une fois dans les réglages, voir [détection des véhicules](detection-model). Réanalysez ensuite les sites importés auparavant. Si le téléchargement est bloqué, l’informatique peut fournir le modèle, voir [déploiement informatique](it-admin).",
      ],
    },
  },
  {
    id: "preliminary-report",
    title: { en: "Why is my report marked as provisional?", de: "Warum ist mein Bericht als vorläufig markiert?", fr: "Pourquoi mon rapport est-il marqué provisoire ?" },
    body: {
      en: [
        "Something is still open: rows that could not be located, sites without a vehicle count, or boundaries nobody has checked. The app lists them before the export and marks them in the report. You can export anyway.",
        "To get rid of the mark, discard the rows without a location and [add them with the right address](map#add-and-delete), reanalyze or enter missing counts, and work through the [review queue](review#queue). The export is blocked only while figures are being recalculated after a parameter change.",
      ],
      de: [
        "Etwas ist noch offen: nicht verortete Zeilen, Standorte ohne Fahrzeugzahl oder Grenzen, die niemand geprüft hat. Die App nennt das vor dem Export und weist es im Bericht aus. Exportieren kannst du trotzdem.",
        "Damit der Vermerk verschwindet, verwirf die Zeilen ohne Standort und [leg sie mit richtiger Adresse neu an](map#add-and-delete), analysiere neu oder trag fehlende Zahlen ein und arbeite die [Prüfliste](review#queue) ab. Gesperrt ist der Export nur, solange Zahlen nach einer Parameteränderung neu berechnet werden.",
      ],
      fr: [
        "Il reste des points ouverts : lignes non localisées, sites sans nombre de véhicules ou limites que personne n’a vérifiées. L’application les énumère avant l’export et les signale dans le rapport. L’export reste possible.",
        "Pour faire disparaître la mention, supprimez les lignes sans emplacement et [ajoutez-les avec la bonne adresse](map#add-and-delete), réanalysez ou saisissez les nombres manquants, et traitez la [file de vérification](review#queue). L’export n’est bloqué que pendant le recalcul après une modification des paramètres.",
      ],
    },
    more: { page: "reports", label: { en: "Reports and export", de: "Berichte und Export", fr: "Rapports et export" } },
  },
  {
    id: "different-figures",
    title: { en: "The figures differ from last time", de: "Die Zahlen sind anders als beim letzten Mal", fr: "Les chiffres diffèrent de la dernière fois" },
    body: {
      en: ["Figures change only for a reason. Check these causes in order:"],
      de: ["Zahlen ändern sich nur aus einem Grund. Prüf diese Ursachen der Reihe nach:"],
      fr: ["Les chiffres ne changent pas sans raison. Vérifiez ces causes dans l’ordre :"],
    },
    list: {
      en: [
        "A filter is active on the dashboard, or a site was declined, which takes it out of the sums.",
        "The site was reanalyzed or recounted, for example on a newer image. The date under the vehicle figure shows it.",
        "Someone corrected a boundary, a count or a value per vehicle. The change history in the tab “Sources & history” names time and initials.",
        "Parameters were changed. They apply to all sites of the portfolio at once.",
        "The app was updated and calculates with a new version of the model. The version is in the tab “Sources & history” and in every report.",
      ],
      de: [
        "Im Dashboard ist ein Filter aktiv, oder ein Standort wurde abgelehnt und fehlt deshalb in den Summen.",
        "Der Standort wurde neu analysiert oder gezählt, etwa auf einem neueren Bild. Das Datum unter der Fahrzeugzahl zeigt es.",
        "Jemand hat eine Grenze, eine Zahl oder einen Wert je Fahrzeug korrigiert. Der Änderungsverlauf im Reiter „Quellen & Verlauf“ nennt Zeit und Kürzel.",
        "Parameter wurden geändert. Sie gelten sofort für alle Standorte des Portfolios.",
        "Die App wurde aktualisiert und rechnet mit einer neuen Version des Modells. Die Version steht im Reiter „Quellen & Verlauf“ und in jedem Bericht.",
      ],
      fr: [
        "Un filtre est actif dans le tableau de bord, ou un site a été refusé et sort donc des totaux.",
        "Le site a été réanalysé ou recompté, par exemple sur une image plus récente. La date sous le nombre de véhicules l’indique.",
        "Quelqu’un a corrigé une limite, un nombre ou une valeur par véhicule. L’historique de l’onglet « Sources & historique » indique l’heure et les initiales.",
        "Des paramètres ont été modifiés. Ils s’appliquent aussitôt à tous les sites du portefeuille.",
        "L’application a été mise à jour et calcule avec une nouvelle version du modèle. La version figure dans l’onglet « Sources & historique » et dans chaque rapport.",
      ],
    },
    after: {
      en: ["To see changes site by site later, save a snapshot today and use “Compare”."],
      de: ["Willst du Änderungen später Standort für Standort sehen, speichere heute einen Stand und nutze „Vergleichen“."],
      fr: ["Pour voir plus tard les changements site par site, enregistrez un état aujourd’hui et utilisez « Comparer »."],
    },
    more: { page: "traceability", label: { en: "Traceability", de: "Nachvollziehbarkeit", fr: "Traçabilité" } },
  },
  {
    id: "logs-and-backup",
    title: { en: "Where are the backup and the log?", de: "Wo finde ich Datensicherung und Protokoll?", fr: "Où trouver la sauvegarde et le journal ?" },
    body: {
      en: [
        "Backup: Settings → Data sources → Backup → “Create backup”. It contains all portfolios of this computer. Make one before a big clean-up, a reinstallation or [moving to another computer](it-admin#move-to-another-computer).",
        "Log: Settings → General → App & support → “Export diagnostics”. The file helps support to find an error. It contains the recent log and no access keys, but it can name sites. Look at it before you send it.",
      ],
      de: [
        "Datensicherung: Einstellungen → Datenquellen → Datensicherung → „Backup erstellen“. Sie enthält alle Portfolios dieses Computers. Leg eine an vor einem großen Aufräumen, einer Neuinstallation oder dem [Umzug auf einen anderen Computer](it-admin#move-to-another-computer).",
        "Protokoll: Einstellungen → Allgemein → App & Support → „Diagnose exportieren“. Die Datei hilft dem Support bei der Fehlersuche. Sie enthält das jüngste Protokoll und keine Zugangsschlüssel, kann aber Standorte nennen. Sieh sie dir an, bevor du sie verschickst.",
      ],
      fr: [
        "Sauvegarde : Réglages → Sources de données → Sauvegarde → « Créer une sauvegarde ». Elle contient tous les portefeuilles de cet ordinateur. Faites-en une avant un grand nettoyage, une réinstallation ou le [passage à un autre ordinateur](it-admin#move-to-another-computer).",
        "Journal : Réglages → Général → Application et support → « Exporter le diagnostic ». Le fichier aide le support à trouver une erreur. Il contient le journal récent et aucune clé d’accès, mais peut nommer des sites. Relisez-le avant de l’envoyer.",
      ],
    },
    more: { page: "settings", label: { en: "Settings explained", de: "Einstellungen erklärt", fr: "Réglages expliqués" } },
  },
];

export const TROUBLESHOOTING_PAGE = sectionsPage(SECTIONS);
