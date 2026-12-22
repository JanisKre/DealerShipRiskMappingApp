import { type Section, sectionsPage } from "@/components/docs-guide";
import type { Localized } from "@/lib/i18n";

/**
 * The parameters page, field by field. Defaults follow
 * desktop-app/src/shared/parameters.ts, labels the app's locale files. The
 * λ example is computed from the app's own tables on the 24-site sample
 * portfolio; recompute it when the loss table or a default changes.
 */

const INTRO: Localized = {
  en: "Parameters are the assumptions behind the figures of one portfolio. You can work without changing any of them. Two are worth a look for every portfolio: the value per vehicle and the reinsurance threshold. Leave the hail EAL values alone unless you have better ones and can name their source.",
  de: "Parameter sind die Annahmen hinter den Zahlen eines Portfolios. Du kannst arbeiten, ohne einen davon zu ändern. Zwei lohnen bei jedem Portfolio einen Blick: der Wert je Fahrzeug und die Rückversicherungs-Schwelle. Die Werte der Hagel-EAL lässt du stehen, solange du keine besseren hast, deren Quelle du nennen kannst.",
  fr: "Les paramètres sont les hypothèses derrière les chiffres d’un portefeuille. Vous pouvez travailler sans en modifier aucun. Deux méritent un regard pour chaque portefeuille : la valeur par véhicule et le seuil de réassurance. Laissez les valeurs de l’EAL grêle telles quelles tant que vous n’en avez pas de meilleures dont vous pouvez citer la source.",
};

const FIELD_HEAD: Localized<string[]> = {
  en: ["Field", "Default", "What it changes"],
  de: ["Feld", "Vorgabe", "Was es ändert"],
  fr: ["Champ", "Valeur par défaut", "Ce qu’il change"],
};

const SECTIONS: Section[] = [
  {
    id: "how-it-works",
    title: { en: "How a change works", de: "So wirkt eine Änderung", fr: "Effet d’une modification" },
    body: {
      en: [
        "A change applies as soon as you leave the field, and it is saved with the portfolio. Other portfolios keep their own parameters. Shares are entered in percent: 15 means 15 %.",
        "The bar at the bottom, “With these values:”, shows the hail EAL and the exposure of the portfolio. In brackets it adds the change since you opened the page, so you can see at once what a new value does. Declined sites are left out.",
        "Fields marked “important” are enough for most portfolios. Each field has a button that resets it to its default.",
      ],
      de: [
        "Eine Änderung gilt, sobald du das Feld verlässt, und wird mit dem Portfolio gespeichert. Andere Portfolios behalten ihre eigenen Parameter. Anteile gibst du in Prozent ein: 15 heißt 15 %.",
        "Die Leiste unten, „Mit diesen Werten:“, zeigt Hagel-EAL und Exposure des Portfolios. In Klammern steht die Änderung seit dem Öffnen der Seite, du siehst also sofort, was ein neuer Wert bewirkt. Abgelehnte Standorte zählen nicht mit.",
        "Für die meisten Portfolios reichen die mit „wichtig“ markierten Felder. Jedes Feld hat einen Knopf, der es auf den Standardwert zurücksetzt.",
      ],
      fr: [
        "Une modification s’applique dès que vous quittez le champ et est enregistrée avec le portefeuille. Les autres portefeuilles gardent leurs propres paramètres. Les parts se saisissent en pourcentage : 15 signifie 15 %.",
        "La barre du bas, « Avec ces valeurs : », affiche l’EAL grêle et l’exposition du portefeuille. Entre parenthèses figure la variation depuis l’ouverture de la page : vous voyez aussitôt l’effet d’une nouvelle valeur. Les sites refusés n’y comptent pas.",
        "Les champs marqués « important » suffisent pour la plupart des portefeuilles. Chaque champ a un bouton qui rétablit sa valeur par défaut.",
      ],
    },
    figure: {
      shot: "parameters-eal",
      caption: {
        en: "The parameters page with the hail EAL group open: the notice on the source of the values, the calibration status, λ per zone, and p and S per damage class.",
        de: "Die Parameterseite mit geöffneter Gruppe Hagel-EAL: der Hinweis zur Herkunft der Werte, der Kalibrierungsstatus, λ je Zone sowie p und S je Schadenklasse.",
        fr: "La page des paramètres avec le groupe EAL grêle ouvert : l’avis sur l’origine des valeurs, le statut de calibrage, λ par zone, puis p et S par classe de dommage.",
      },
      legend: {
        en: [
          "The formula, the source of the values and the mean loss per damaged vehicle.",
          "The calibration status. “Calibrated” needs a source and a date.",
          "λ per zone. With the default the app uses the value of the postcode.",
          "p: the share of each damage class.",
          "S: the loss per vehicle in each class.",
        ],
        de: [
          "Die Formel, die Herkunft der Werte und der mittlere Schaden je beschädigtem Fahrzeug.",
          "Der Kalibrierungsstatus. „Kalibriert“ braucht Quelle und Datum.",
          "λ je Zone. Mit der Vorgabe nutzt die App den Wert der Postleitzahl.",
          "p: der Anteil jeder Schadenklasse.",
          "S: der Schaden je Fahrzeug in jeder Klasse.",
        ],
        fr: [
          "La formule, l’origine des valeurs et le dommage moyen par véhicule endommagé.",
          "Le statut de calibrage. « Calibré » exige une source et une date.",
          "λ par zone. Avec la valeur par défaut, l’application utilise celle du code postal.",
          "p : la part de chaque classe de dommage.",
          "S : le dommage par véhicule dans chaque classe.",
        ],
      },
    },
  },
  {
    id: "recalculation",
    title: { en: "What is recalculated, and when", de: "Was wann neu gerechnet wird", fr: "Ce qui est recalculé, et quand" },
    body: {
      en: [
        "Most changes act at once on the stored vehicle counts and boundaries. The app does not load new images or count again for them. Only three technical thresholds need a new analysis of the site.",
        "If a recalculation fails, the dashboard says: “1 location was scored with other parameters than the current ones.” Until you choose “Recalculate” there, the totals mix two sets of parameters. Exports show the same in the column “Computed with current parameters”.",
      ],
      de: [
        "Die meisten Änderungen wirken sofort auf die gespeicherten Fahrzeugzahlen und Grenzen. Die App lädt dafür keine neuen Bilder und zählt nicht neu. Nur drei technische Schwellen brauchen eine neue Analyse des Standorts.",
        "Schlägt eine Neuberechnung fehl, meldet das Dashboard: „1 Standort wurde mit anderen Parametern berechnet als den aktuellen.“ Bis du dort „Neu berechnen“ wählst, mischen die Summen zwei Parameterstände. Exporte zeigen dasselbe in der Spalte „Mit aktuellen Parametern gerechnet“.",
      ],
      fr: [
        "La plupart des modifications agissent aussitôt sur les comptages et les limites enregistrés. L’application ne charge pas de nouvelles images et ne recompte pas. Seuls trois seuils techniques demandent une nouvelle analyse du site.",
        "Si un recalcul échoue, le tableau de bord indique : « 1 site a été calculé avec d’autres paramètres que les paramètres actuels. » Tant que vous n’y choisissez pas « Recalculer », les totaux mélangent deux jeux de paramètres. Les exports l’indiquent dans la colonne « Calculé avec les paramètres actuels ».",
      ],
    },
    table: {
      head: {
        en: ["You change", "What happens"],
        de: ["Du änderst", "Was passiert"],
        fr: ["Vous modifiez", "Ce qui se passe"],
      },
      rows: {
        en: [
          ["Value per vehicle, area per vehicle, λ, p, S, calibration status", "Every analyzed site is scored again at once. The [parameter ID](traceability#version-trail) changes."],
          ["Accumulation radius, reinsurance threshold, capacities, scenario shares, review thresholds", "Accumulations, notices, capacity and scenarios change at once. EAL and exposure of the sites stay as they are."],
          ["Boundary-review confidence", "The app decides again at once which boundaries need a check. The boundaries themselves stay."],
          ["Detection confidence", "Only new counts use it. Re-analyze the sites or count them again."],
          ["Maximum distance to the address point, radius of the estimated boundary", "Only newly detected boundaries use them. Re-analyze the sites."],
        ],
        de: [
          ["Wert je Fahrzeug, Fläche pro Fahrzeug, λ, p, S, Kalibrierungsstatus", "Jeder analysierte Standort wird sofort neu bewertet. Die [Parameter-ID](traceability#version-trail) ändert sich."],
          ["Kumulationsradius, Rückversicherungs-Schwelle, Kapazitäten, Szenarioquoten, Prüfschwellen", "Kumulationen, Hinweise, Kapazität und Szenarien ändern sich sofort. EAL und Exposure der Standorte bleiben."],
          ["Prüfschwelle Sicherheit der Grundstücksgrenze", "Die App entscheidet sofort neu, welche Grenzen zu prüfen sind. Die Grenzen selbst bleiben."],
          ["Erkennungssicherheit", "Nur neue Zählungen nutzen sie. Analysiere die Standorte neu oder zähle sie neu."],
          ["Maximaler Abstand zum Adresspunkt, Radius der geschätzten Grenze", "Nur neu ermittelte Grenzen nutzen sie. Analysiere die Standorte neu."],
        ],
        fr: [
          ["Valeur par véhicule, surface par véhicule, λ, p, S, statut de calibrage", "Chaque site analysé est aussitôt réévalué. L’[ID des paramètres](traceability#version-trail) change."],
          ["Rayon de cumul, seuil de réassurance, capacités, taux de scénario, seuils de vérification", "Cumuls, notes, capacité et scénarios changent aussitôt. L’EAL et l’exposition des sites restent inchangées."],
          ["Seuil de vérification : confiance de la limite", "L’application décide aussitôt à nouveau quelles limites sont à vérifier. Les limites elles-mêmes restent."],
          ["Confiance de détection", "Seuls les nouveaux comptages l’utilisent. Relancez l’analyse des sites ou recomptez-les."],
          ["Distance maximale au point d’adresse, rayon de la limite estimée", "Seules les limites nouvellement déterminées les utilisent. Relancez l’analyse des sites."],
        ],
      },
    },
  },
  {
    id: "exposure",
    title: { en: "Exposure & underwriting capacity", de: "Exposure & Zeichnungskapazität", fr: "Exposition et capacité de souscription" },
    body: {
      en: [
        "Set the value per vehicle to the average of your portfolio. A value entered for a single site, in the import or under “Contract & notes”, always comes first.",
        "The app does not tell vehicle types apart. A van or truck has the same value as a car, so raise the value at sites with many expensive vehicles.",
      ],
      de: [
        "Stelle den Wert je Fahrzeug auf den Durchschnitt deines Portfolios. Ein Wert für einen einzelnen Standort, aus dem Import oder unter „Vertrag & Notizen“, geht immer vor.",
        "Die App unterscheidet keine Fahrzeugarten. Ein Transporter oder Lkw hat denselben Wert wie ein Pkw; hebe den Wert also bei Standorten mit vielen teuren Fahrzeugen an.",
      ],
      fr: [
        "Réglez la valeur par véhicule sur la moyenne de votre portefeuille. Une valeur propre à un site, issue de l’import ou saisie sous « Contrat & notes », est toujours prioritaire.",
        "L’application ne distingue pas les types de véhicules. Un utilitaire ou un camion a la même valeur qu’une voiture ; augmentez donc la valeur pour les sites qui comptent beaucoup de véhicules chers.",
      ],
    },
    table: {
      head: FIELD_HEAD,
      rows: {
        en: [
          ["Value per vehicle", "€25,000", "Exposure = vehicles × this value. It also caps the loss per vehicle S, so it [rarely moves the EAL](traceability#vehicle-value)."],
          ["Default value per vehicle", "€25,000", "Hidden while it equals the value per vehicle, which it follows. You see it only in older portfolios."],
          ["Area per vehicle", "25 m²", "Parking capacity = lot area ÷ this value. It drives only the notice “Parking spaces over capacity”. Without a detection model the app estimates vehicles with a fixed 25 m²; this field does not change that."],
        ],
        de: [
          ["Wert je Fahrzeug", "25.000 €", "Exposure = Fahrzeuge × dieser Wert. Er begrenzt auch den Schaden je Fahrzeug S und [bewegt die EAL deshalb selten](traceability#vehicle-value)."],
          ["Standard-Wert je Fahrzeug", "25.000 €", "Ausgeblendet, solange er dem Wert je Fahrzeug entspricht; er folgt ihm. Sichtbar ist er nur in älteren Portfolios."],
          ["Fläche pro Fahrzeug", "25 m²", "Stellplatzkapazität = Grundstücksfläche ÷ dieser Wert. Davon hängt nur der Hinweis „Stellplätze überbelegt“ ab. Ohne Erkennungsmodell schätzt die App die Fahrzeuge mit festen 25 m²; daran ändert dieses Feld nichts."],
        ],
        fr: [
          ["Valeur par véhicule", "25 000 €", "Exposition = véhicules × cette valeur. Elle plafonne aussi le dommage par véhicule S et [ne modifie donc guère l’EAL](traceability#vehicle-value)."],
          ["Valeur par véhicule par défaut", "25 000 €", "Masquée tant qu’elle est égale à la valeur par véhicule, qu’elle suit. Visible seulement dans d’anciens portefeuilles."],
          ["Surface par véhicule", "25 m²", "Capacité de stationnement = surface du terrain ÷ cette valeur. Elle ne commande que la note « Places de stationnement en surcapacité ». Sans modèle de détection, l’application estime les véhicules avec 25 m² fixes ; ce champ n’y change rien."],
        ],
      },
    },
  },
  {
    id: "hail-eal",
    title: { en: "Hail EAL", de: "Hagel-EAL", fr: "EAL grêle" },
    body: {
      en: [
        "These values drive the expected annual loss of every site. The defaults come from the app’s postcode loss table at 2025 prices. Its data source is not documented, so do not treat them as calibrated.",
        "The app warns you when a zone has a lower λ than the zone below it, when a λ is above 1 and when the shares p do not add up to 100 %. It normalizes the shares and still calculates.",
      ],
      de: [
        "Diese Werte bestimmen den erwarteten Jahresschaden jedes Standorts. Die Vorgaben stammen aus der PLZ-Schadentabelle der App zu Preisen von 2025. Deren Datenquelle ist nicht dokumentiert, behandle die Werte also nicht als kalibriert.",
        "Die App warnt, wenn eine Zone ein kleineres λ hat als die Zone darunter, wenn ein λ über 1 liegt und wenn die Anteile p nicht 100 % ergeben. Sie normiert die Anteile und rechnet trotzdem.",
      ],
      fr: [
        "Ces valeurs déterminent la perte annuelle attendue de chaque site. Les valeurs par défaut proviennent du tableau de sinistres par code postal de l’application, aux prix de 2025. Sa source de données n’est pas documentée : ne les considérez donc pas comme calibrées.",
        "L’application vous avertit lorsqu’une zone a un λ plus bas que la zone inférieure, lorsqu’un λ dépasse 1 et lorsque les parts p ne totalisent pas 100 %. Elle normalise les parts et calcule quand même.",
      ],
    },
    table: {
      head: FIELD_HEAD,
      rows: {
        en: [
          ["Frequency λ, zone 1 to 6", "0.0014 · 0.0021 · 0.0046 · 0.0057 · 0.0077 · 0.0116", "Hail damages per vehicle and year. Used only where the loss table has no value for the postcode, or [once you change it](parameters#zone-lambda-trap)."],
          ["Probability p, small · medium · large", "50 % · 39.975 % · 10.025 %", "Share of damages in each size class."],
          ["Severity S, small · medium · large", "€2,119 · €5,621 · €13,991", "Loss per damaged vehicle in each class, never more than the value per vehicle."],
        ],
        de: [
          ["Häufigkeit λ, Zone 1 bis 6", "0,0014 · 0,0021 · 0,0046 · 0,0057 · 0,0077 · 0,0116", "Hagelschäden je Fahrzeug und Jahr. Gilt nur, wo die Schadentabelle keinen Wert für die Postleitzahl hat, oder [sobald du ihn änderst](parameters#zone-lambda-trap)."],
          ["Wahrscheinlichkeit p, klein · mittel · groß", "50 % · 39,975 % · 10,025 %", "Anteil der Schäden je Größenklasse."],
          ["Schadenhöhe S, klein · mittel · groß", "2.119 € · 5.621 € · 13.991 €", "Schaden je beschädigtem Fahrzeug in jeder Klasse, nie mehr als der Wert je Fahrzeug."],
        ],
        fr: [
          ["Fréquence λ, zones 1 à 6", "0,0014 · 0,0021 · 0,0046 · 0,0057 · 0,0077 · 0,0116", "Dommages de grêle par véhicule et par an. Valable seulement si le tableau n’a pas de valeur pour le code postal, ou [dès que vous la modifiez](parameters#zone-lambda-trap)."],
          ["Probabilité p, petit · moyen · grand", "50 % · 39,975 % · 10,025 %", "Part des dommages dans chaque classe de taille."],
          ["Dommage S, petit · moyen · grand", "2 119 € · 5 621 € · 13 991 €", "Dommage par véhicule endommagé dans chaque classe, jamais plus que la valeur par véhicule."],
        ],
      },
    },
    more: { page: "hail-model", label: { en: "How the hail EAL is calculated", de: "So wird die Hagel-EAL berechnet", fr: "Calcul de l’EAL grêle" } },
  },
  {
    id: "zone-lambda-trap",
    title: { en: "Careful: a changed λ replaces postcode values", de: "Vorsicht: Ein geändertes λ ersetzt die PLZ-Werte", fr: "Attention : un λ modifié remplace les valeurs par code postal" },
    body: {
      en: [
        "With the default λ, almost every German site uses the value of its own postcode. As soon as you change the λ of a zone, all sites in that zone use your one value instead. The change can therefore go the other way than you expect.",
        "Example from the sample portfolio with 24 sites: λ of zone 1 is raised from 0.0014 to 0.0015. The hail EAL of the portfolio does not rise. It falls from €25,438 to €24,216, because the postcode values of five sites were higher than 0.0015.",
        "Within one zone the postcode values differ widely. In zone 1 they run from 0.0001 to 0.0100, and about 60 % of the postcodes lie below the zone’s default. To return to the postcode values, reset the field to its default.",
        "Do not edit λ to correct a single site. Correct the vehicle count, the value per vehicle or the address there.",
      ],
      de: [
        "Beim Standard-λ rechnet fast jeder deutsche Standort mit dem Wert seiner eigenen Postleitzahl. Sobald du das λ einer Zone änderst, nutzen alle Standorte dieser Zone stattdessen deinen einen Wert. Die Änderung kann deshalb in die andere Richtung gehen, als du erwartest.",
        "Beispiel aus dem Musterportfolio mit 24 Standorten: λ der Zone 1 steigt von 0,0014 auf 0,0015. Die Hagel-EAL des Portfolios steigt nicht. Sie fällt von 25.438 € auf 24.216 €, weil die PLZ-Werte von fünf Standorten über 0,0015 lagen.",
        "Innerhalb einer Zone unterscheiden sich die PLZ-Werte stark. In Zone 1 reichen sie von 0,0001 bis 0,0100, und rund 60 % der Postleitzahlen liegen unter der Vorgabe der Zone. Um zu den PLZ-Werten zurückzukehren, setzt du das Feld auf den Standardwert zurück.",
        "Ändere λ nicht, um einen einzelnen Standort zu korrigieren. Korrigiere dort die Fahrzeugzahl, den Wert je Fahrzeug oder die Adresse.",
      ],
      fr: [
        "Avec le λ par défaut, presque chaque site allemand utilise la valeur de son propre code postal. Dès que vous modifiez le λ d’une zone, tous les sites de cette zone utilisent votre valeur unique. L’effet peut donc être contraire à ce que vous attendez.",
        "Exemple tiré du portefeuille d’exemple de 24 sites : le λ de la zone 1 passe de 0,0014 à 0,0015. L’EAL grêle du portefeuille n’augmente pas. Elle baisse de 25 438 € à 24 216 €, car les valeurs par code postal de cinq sites dépassaient 0,0015.",
        "Au sein d’une même zone, les valeurs par code postal varient fortement. En zone 1, elles vont de 0,0001 à 0,0100, et environ 60 % des codes postaux se situent sous la valeur par défaut de la zone. Pour revenir aux valeurs par code postal, rétablissez la valeur par défaut du champ.",
        "Ne modifiez pas λ pour corriger un seul site. Corrigez-y le nombre de véhicules, la valeur par véhicule ou l’adresse.",
      ],
    },
    table: {
      head: {
        en: ["Site in zone 1", "Vehicles", "λ of the postcode", "EAL before", "EAL with λ = 0.0015"],
        de: ["Standort in Zone 1", "Fahrzeuge", "λ der Postleitzahl", "EAL vorher", "EAL mit λ = 0,0015"],
        fr: ["Site en zone 1", "Véhicules", "λ du code postal", "EAL avant", "EAL avec λ = 0,0015"],
      },
      rows: {
        en: [
          ["Autohaus Gummersbach", "130", "0.00361", "€2,212", "€918"],
          ["Autohaus Berlin 2", "664", "0.00099", "€3,085", "€4,690"],
          ["Autohaus Husum", "17", "0.00034", "€28", "€120"],
        ],
        de: [
          ["Autohaus Gummersbach", "130", "0,00361", "2.212 €", "918 €"],
          ["Autohaus Berlin 2", "664", "0,00099", "3.085 €", "4.690 €"],
          ["Autohaus Husum", "17", "0,00034", "28 €", "120 €"],
        ],
        fr: [
          ["Autohaus Gummersbach", "130", "0,00361", "2 212 €", "918 €"],
          ["Autohaus Berlin 2", "664", "0,00099", "3 085 €", "4 690 €"],
          ["Autohaus Husum", "17", "0,00034", "28 €", "120 €"],
        ],
      },
    },
  },
  {
    id: "calibration",
    title: { en: "Calibration status", de: "Kalibrierungsstatus", fr: "Statut de calibrage" },
    body: {
      en: [
        "Choose “Calibrated” only when λ, p and S were set against loss data, and name the source and the date. Everyone who can open the portfolio can set the status. The app checks that both fields are filled, not whether the statement is true, and it knows no approval step. Agree in your team who may set it.",
        "The status changes no amount. It changes the notice in the app and in every export, and it lifts the cap of 60 % on the confidence of the result.",
      ],
      de: [
        "Wähle „Kalibriert“ nur, wenn λ, p und S an Schadendaten ausgerichtet wurden, und nenne Quelle und Stand. Den Status kann jede Person setzen, die das Portfolio öffnen kann. Die App prüft, ob beide Felder gefüllt sind, nicht, ob die Angabe stimmt, und kennt keine Freigabe. Legt im Team fest, wer ihn setzen darf.",
        "Der Status ändert keinen Betrag. Er ändert den Hinweis in der App und in jedem Export und hebt die Obergrenze von 60 % für die Konfidenz des Ergebnisses auf.",
      ],
      fr: [
        "Choisissez « Calibré » uniquement si λ, p et S ont été ajustés sur des données de sinistres, et indiquez la source et la date. Toute personne qui peut ouvrir le portefeuille peut fixer ce statut. L’application vérifie que les deux champs sont remplis, pas que l’indication est exacte, et ne connaît pas d’étape de validation. Convenez dans l’équipe de qui peut le fixer.",
        "Le statut ne change aucun montant. Il change l’avis dans l’application et dans chaque export, et lève le plafond de 60 % sur la confiance du résultat.",
      ],
    },
    table: {
      head: {
        en: ["Status", "When it applies"],
        de: ["Status", "Wann er gilt"],
        fr: ["Statut", "Quand il s’applique"],
      },
      rows: {
        en: [
          ["“Default values”", "λ, p and S are unchanged."],
          ["“Own values”", "You changed λ, p or S. Also after a later change to calibrated values, or when the source or date is removed."],
          ["“Calibrated”", "Source and date are entered and you chose the status."],
        ],
        de: [
          ["„Standardwerte“", "λ, p und S sind unverändert."],
          ["„Eigene Werte“", "Du hast λ, p oder S geändert. Auch nach einer späteren Änderung kalibrierter Werte oder wenn Quelle oder Stand gelöscht wird."],
          ["„Kalibriert“", "Quelle und Stand sind eingetragen und du hast den Status gewählt."],
        ],
        fr: [
          ["« Valeurs par défaut »", "λ, p et S sont inchangés."],
          ["« Valeurs propres »", "Vous avez modifié λ, p ou S. Aussi après une modification ultérieure de valeurs calibrées, ou si la source ou la date est supprimée."],
          ["« Calibré »", "La source et la date sont saisies et vous avez choisi ce statut."],
        ],
      },
    },
  },
  {
    id: "portfolio-scenarios",
    title: { en: "Portfolio, PML & scenarios", de: "Portfolio, PML & Szenarien", fr: "Portefeuille, PML et scénarios" },
    body: {
      en: [
        "This group decides which sites count as one accumulation, how much of it you want to write and how severe a scenario is. None of these fields changes the EAL.",
        "The reinsurance threshold is also the underwriting capacity of each accumulation. Set it to the limit your team works with; the default of €50 million is only a placeholder.",
      ],
      de: [
        "Diese Gruppe legt fest, welche Standorte als eine Kumulation gelten, wie viel davon ihr zeichnen wollt und wie schwer ein Szenario ist. Keines dieser Felder ändert die EAL.",
        "Die Rückversicherungs-Schwelle ist zugleich die Zeichnungskapazität jeder Kumulation. Stelle sie auf die Grenze, mit der ihr arbeitet; die Vorgabe von 50 Mio. € ist nur ein Platzhalter.",
      ],
      fr: [
        "Ce groupe détermine quels sites forment un cumul, combien vous voulez en souscrire et la gravité d’un scénario. Aucun de ces champs ne modifie l’EAL.",
        "Le seuil de réassurance est aussi la capacité de souscription de chaque cumul. Réglez-le sur la limite de votre équipe ; la valeur par défaut de 50 millions d’euros n’est qu’une valeur provisoire.",
      ],
    },
    table: {
      head: FIELD_HEAD,
      rows: {
        en: [
          ["Accumulation radius", "10 km", "Greatest distance between two neighbors in one [accumulation](hail-scenarios#accumulations). Neighbors chain."],
          ["Reinsurance threshold", "€50,000,000", "Notice above it, and [capacity](hail-scenarios#capacity) per accumulation. 0 means none."],
          ["Underwriting capacity hail zone 1 to 6", "0 (none)", "Highest exposure you want to write in each zone. Shows a capacity bar on the dashboard."],
          ["Low scenario damage share", "5 %", "Damage rate for a mixture of rain and hail in a hail scenario."],
          ["Medium scenario damage share", "15 %", "The “Loss scenario” of sites and accumulations, and the hail class “hail”."],
          ["High scenario damage share", "30 %", "Damage rate for large hail."],
          ["Extreme scenario damage share", "55 %", "Only for a line you draw on the map with the strength “Extreme”."],
        ],
        de: [
          ["Kumulationsradius", "10 km", "Größter Abstand zweier Nachbarn in einer [Kumulation](hail-scenarios#accumulations). Nachbarn verketten sich."],
          ["Rückversicherungs-Schwelle", "50.000.000 €", "Hinweis darüber und [Kapazität](hail-scenarios#capacity) je Kumulation. 0 heißt keine."],
          ["Zeichnungskapazität Hagelzone 1 bis 6", "0 (keine)", "Höchstes Exposure, das ihr je Zone zeichnen wollt. Zeigt einen Kapazitätsbalken im Dashboard."],
          ["Szenarioquote Niedrig", "5 %", "Schadensatz für ein Gemisch aus Regen und Hagel im Hagelszenario."],
          ["Szenarioquote Mittel", "15 %", "Das „Schadenszenario“ von Standorten und Kumulationen und die Hagelklasse „Hagel“."],
          ["Szenarioquote Hoch", "30 %", "Schadensatz für großen Hagel."],
          ["Szenarioquote Extrem", "55 %", "Nur für eine auf der Karte gezeichnete Linie mit der Stärke „Extrem“."],
        ],
        fr: [
          ["Rayon de cumul", "10 km", "Distance maximale entre deux voisins d’un même [cumul](hail-scenarios#accumulations). Les voisins s’enchaînent."],
          ["Seuil de réassurance", "50 000 000 €", "Note au-delà, et [capacité](hail-scenarios#capacity) par cumul. 0 signifie aucune."],
          ["Capacité de souscription zone de grêle 1 à 6", "0 (aucune)", "Exposition maximale que vous voulez souscrire par zone. Affiche une barre de capacité dans le tableau de bord."],
          ["Taux scénario faible", "5 %", "Taux de dommage pour un mélange de pluie et de grêle dans un scénario."],
          ["Taux scénario moyen", "15 %", "Le « Scénario de sinistre » des sites et des cumuls, et la classe « grêle »."],
          ["Taux scénario élevé", "30 %", "Taux de dommage pour la grosse grêle."],
          ["Taux scénario extrême", "55 %", "Uniquement pour une ligne dessinée sur la carte avec l’intensité « Extrême »."],
        ],
      },
    },
  },
  {
    id: "pml",
    title: { en: "The PML fields", de: "Die PML-Felder", fr: "Les champs PML" },
    body: {
      en: [
        "Ignore “Advanced: PML for the AI chat”. The app calculates no PML and shows none on any page or in any export. Only the 100-year share (55 %) and the radius (100 km) are read, for a stress figure without a return period that the optional AI chat receives.",
      ],
      de: [
        "Übergehe „Erweitert: PML für den KI-Chat“. Die App rechnet kein PML und zeigt auf keiner Seite und in keinem Export eines. Gelesen werden nur der 100-Jahres-Wert (55 %) und der Umkreis (100 km), für eine Stresszahl ohne Wiederkehrperiode, die der optionale KI-Chat erhält.",
      ],
      fr: [
        "Ignorez « Avancé : PML pour le chat IA ». L’application ne calcule pas de PML et n’en affiche sur aucune page ni dans aucun export. Seuls le taux à 100 ans (55 %) et le rayon (100 km) sont lus, pour un chiffre de stress sans période de retour transmis au chat IA facultatif.",
      ],
    },
  },
  {
    id: "review-notes",
    title: { en: "Review notes", de: "Prüfhinweise", fr: "Points de contrôle" },
    body: {
      en: ["These thresholds decide when the dashboard tile “Review notes” raises a [note](hail-scenarios#notices). They change no amount, and the review queue has rules of its own."],
      de: ["Diese Schwellen legen fest, wann die Dashboard-Kachel „Prüfhinweise“ einen [Hinweis](hail-scenarios#notices) gibt. Sie ändern keinen Betrag, und die Prüfliste hat eigene Regeln."],
      fr: ["Ces seuils déterminent quand la tuile « Points à vérifier » du tableau de bord émet une [note](hail-scenarios#notices). Ils ne changent aucun montant, et la file de vérification a ses propres règles."],
    },
    table: {
      head: FIELD_HEAD,
      rows: {
        en: [
          ["Hail-zone review threshold", "5", "Critical notice from this zone on. The dashboard tile “In hail zone ≥ 4” always counts from zone 4."],
          ["Overcapacity alert threshold", "1.0", "Notice when more vehicles are counted than the lot has room for. 1.0 means 100 %."],
          ["EAL-share alert threshold", "20 %", "Notice for a site that carries at least this share of the portfolio’s EAL. It needs at least five sites with a vehicle count, and they must be at least half of the analyzed sites. The share is taken of the whole portfolio without declined sites, also when a filter is set."],
        ],
        de: [
          ["Prüfschwelle Hagelzone", "5", "Kritischer Hinweis ab dieser Zone. Die Kachel „In Hagelzone ≥ 4“ im Dashboard zählt immer ab Zone 4."],
          ["Warnschwelle Überkapazität", "1,0", "Hinweis, wenn mehr Fahrzeuge gezählt sind, als das Gelände Platz hat. 1,0 heißt 100 %."],
          ["Warnschwelle EAL-Anteil", "20 %", "Hinweis für einen Standort mit mindestens diesem Anteil an der Portfolio-EAL. Nötig sind mindestens fünf Standorte mit Fahrzeugzahl, die mindestens die Hälfte der analysierten ausmachen. Der Anteil bezieht sich auf das ganze Portfolio ohne abgelehnte Standorte, auch wenn ein Filter gesetzt ist."],
        ],
        fr: [
          ["Seuil de vérification zone de grêle", "5", "Note critique à partir de cette zone. La tuile « En zone de grêle ≥ 4 » du tableau de bord compte toujours à partir de la zone 4."],
          ["Seuil d’alerte surcapacité", "1,0", "Note lorsque l’on compte plus de véhicules que le terrain ne peut en accueillir. 1,0 signifie 100 %."],
          ["Seuil d’alerte part de l’EAL", "20 %", "Note pour un site qui porte au moins cette part de l’EAL du portefeuille. Il faut au moins cinq sites avec un nombre de véhicules, soit au moins la moitié des sites analysés. La part se rapporte à tout le portefeuille sans les sites refusés, même si un filtre est actif."],
        ],
      },
    },
  },
  {
    id: "advanced",
    title: { en: "Advanced: boundary and detection thresholds", de: "Erweitert: Grenz- und Erkennungsschwellen", fr: "Avancé : seuils de limite et de détection" },
    body: {
      en: [
        "Leave this group alone. If a boundary or a count is wrong, correct it at the site instead.",
        "“Detection confidence” 22 % means: the app uses the model’s own threshold (55 % for the recommended model). Any other number replaces it. 30 % is therefore lower than what applies now and finds more false vehicles.",
      ],
      de: [
        "Lass diese Gruppe unverändert. Ist eine Grenze oder eine Zählung falsch, korrigiere sie am Standort.",
        "22 % bei „Erkennungssicherheit“ heißt: Die App nutzt die eigene Schwelle des Modells (55 % beim empfohlenen Modell). Jede andere Zahl ersetzt sie. 30 % liegen also unter dem, was jetzt gilt, und bringen mehr falsche Treffer.",
      ],
      fr: [
        "Ne touchez pas à ce groupe. Si une limite ou un comptage est faux, corrigez-le sur le site.",
        "22 % pour « Confiance de détection » signifie : l’application utilise le seuil propre au modèle (55 % pour le modèle recommandé). Tout autre nombre le remplace. 30 % est donc plus bas que le seuil actuel et produit davantage de fausses détections.",
      ],
    },
    table: {
      head: FIELD_HEAD,
      rows: {
        en: [
          ["Detection confidence", "22 % (model’s own threshold)", "Lower finds more vehicles and more false ones. Applies to new counts."],
          ["Boundary-confidence alert threshold", "30 %", "Dashboard notice “Uncertain lot boundary” at or below this value."],
          ["Boundary-review confidence", "70 %", "Below it, a boundary is marked “Check boundary”."],
          ["Boundary-review top-two margin", "10 %", "No effect on boundaries the current version detects."],
          ["Boundary-review source agreement", "35 %", "No effect on boundaries the current version detects. The note “Boundary sources do not sufficiently agree” uses a fixed 35 %, whatever stands here."],
          ["Maximum distance to the address point", "35 m", "How far from the address a parcel may lie and still be taken. New analyses only."],
          ["Radius of the estimated boundary (circle)", "160 m", "Size of the circle when no parcel is found. New analyses only."],
        ],
        de: [
          ["Erkennungssicherheit", "22 % (Schwelle des Modells)", "Niedriger findet mehr Fahrzeuge und mehr falsche. Gilt für neue Zählungen."],
          ["Warnschwelle Sicherheit der Grundstücksgrenze", "30 %", "Hinweis „Unsichere Grundstücksgrenze“ im Dashboard bei diesem Wert oder darunter."],
          ["Prüfschwelle Sicherheit der Grundstücksgrenze", "70 %", "Darunter trägt eine Grenze „Grenze prüfen“."],
          ["Prüfschwelle Abstand zum zweitbesten Vorschlag", "10 %", "Keine Wirkung auf Grenzen, die die aktuelle Version ermittelt."],
          ["Prüfschwelle Quellenübereinstimmung", "35 %", "Keine Wirkung auf Grenzen, die die aktuelle Version ermittelt. Der Hinweis „Grenzquellen stimmen nicht ausreichend überein“ nutzt feste 35 %, egal was hier steht."],
          ["Maximaler Abstand zum Adresspunkt", "35 m", "Wie weit ein Flurstück von der Adresse entfernt sein darf, um noch zu gelten. Nur bei neuen Analysen."],
          ["Radius der geschätzten Grenze (Kreis)", "160 m", "Größe des Kreises, wenn kein Flurstück gefunden wird. Nur bei neuen Analysen."],
        ],
        fr: [
          ["Confiance de détection", "22 % (seuil du modèle)", "Plus bas trouve plus de véhicules, et plus de faux. Vaut pour les nouveaux comptages."],
          ["Seuil d’alerte confiance de la limite", "30 %", "Note « Limite du terrain incertaine » dans le tableau de bord à cette valeur ou en dessous."],
          ["Seuil de vérification : confiance de la limite", "70 %", "En dessous, une limite porte la mention « Vérifier la limite »."],
          ["Seuil de vérification : écart avec la 2e proposition", "10 %", "Sans effet sur les limites déterminées par la version actuelle."],
          ["Seuil de vérification : concordance des sources", "35 %", "Sans effet sur les limites déterminées par la version actuelle. La note « Les sources de limites ne concordent pas suffisamment » utilise 35 % fixes, quelle que soit cette valeur."],
          ["Distance maximale au point d’adresse", "35 m", "Distance jusqu’à laquelle une parcelle est encore retenue. Nouvelles analyses uniquement."],
          ["Rayon de la limite estimée (cercle)", "160 m", "Taille du cercle lorsqu’aucune parcelle n’est trouvée. Nouvelles analyses uniquement."],
        ],
      },
    },
  },
  {
    id: "templates",
    title: { en: "Templates and reset", de: "Vorlagen und Zurücksetzen", fr: "Modèles et réinitialisation" },
    body: {
      en: [
        "A template carries your parameters to other portfolios. “Save as template” stores the current set under a name, for all portfolios on this computer. An existing name is replaced.",
        "“Apply template…” sets the parameters of the open portfolio, and the import offers the same choice for a new one. A template does not stay linked: changing it later leaves the portfolios that used it as they are.",
        "“Reset to defaults” says how many values it will overwrite and asks first. “Undo” in the message afterwards brings them back. A calibration status is reset as well.",
      ],
      de: [
        "Eine Vorlage überträgt deine Parameter auf andere Portfolios. „Als Vorlage speichern“ legt den aktuellen Satz unter einem Namen ab, für alle Portfolios auf diesem Computer. Ein bestehender Name wird ersetzt.",
        "„Vorlage anwenden…“ setzt die Parameter des geöffneten Portfolios, und der Import bietet dieselbe Wahl für ein neues. Eine Vorlage bleibt nicht verknüpft: Änderst du sie später, bleiben die Portfolios, die sie genutzt haben, wie sie sind.",
        "„Auf Standardwerte zurücksetzen“ nennt, wie viele Werte überschrieben werden, und fragt nach. „Rückgängig“ in der Meldung danach holt sie zurück. Auch ein Kalibrierungsstatus wird zurückgesetzt.",
      ],
      fr: [
        "Un modèle transporte vos paramètres vers d’autres portefeuilles. « Enregistrer comme modèle » enregistre le jeu actuel sous un nom, pour tous les portefeuilles de cet ordinateur. Un nom existant est remplacé.",
        "« Appliquer un modèle… » règle les paramètres du portefeuille ouvert, et l’import propose le même choix pour un nouveau. Un modèle ne reste pas lié : si vous le modifiez plus tard, les portefeuilles qui l’ont utilisé ne changent pas.",
        "« Réinitialiser les valeurs » indique combien de valeurs seront écrasées et demande confirmation. « Annuler » dans le message qui suit les rétablit. Un statut de calibrage est aussi réinitialisé.",
      ],
    },
  },
  {
    id: "change-log",
    title: { en: "Parameter change log", de: "Änderungsverlauf der Parameter", fr: "Historique des modifications des paramètres" },
    body: {
      en: [
        "The log at the end of the page shows who changed which parameter, from which value to which, when, and the calibration status afterwards. It keeps the newest 200 entries per portfolio.",
        "Your name appears only if you entered your short name under Settings → General. Otherwise the entry says “no initials”. The log is part of an export only when “Include notes and history in report, Excel and portfolio file” is switched on.",
      ],
      de: [
        "Der Verlauf am Ende der Seite zeigt, wer welchen Parameter von welchem auf welchen Wert gesetzt hat, wann, und den Kalibrierungsstatus danach. Er behält die neuesten 200 Einträge je Portfolio.",
        "Dein Kürzel steht nur dort, wenn du es unter Einstellungen → Allgemein eingetragen hast. Sonst steht im Eintrag „ohne Kürzel“. In einem Export steht der Verlauf nur, wenn „Notizen und Verlauf in Bericht, Excel und Portfolio-Datei aufnehmen“ eingeschaltet ist.",
      ],
      fr: [
        "L’historique en bas de page montre qui a modifié quel paramètre, de quelle valeur à quelle valeur, quand, et le statut de calibrage ensuite. Il conserve les 200 entrées les plus récentes par portefeuille.",
        "Vos initiales n’y figurent que si vous les avez saisies sous Réglages → Général. Sinon, l’entrée indique « sans initiales ». L’historique ne figure dans un export que si « Inclure notes et historique dans le rapport, Excel et le fichier portefeuille » est activé.",
      ],
    },
    more: { page: "traceability", label: { en: "Prove how a figure was calculated", de: "Belegen, wie eine Zahl entstanden ist", fr: "Prouver comment un chiffre a été calculé" } },
  },
];

export const PARAMETERS_PAGE = sectionsPage(SECTIONS, INTRO);
