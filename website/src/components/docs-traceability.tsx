import { type Section, sectionsPage } from "@/components/docs-guide";
import type { Localized } from "@/lib/i18n";

/**
 * How to prove a figure. The worked example is the site in the screenshots
 * (sample portfolio, 69469 Weinheim), recomputed with the app's own
 * shared/risk-math.ts and shared/hail-loss-table.ts. Recompute it when a
 * default, the loss table or the screenshots change.
 */

const INTRO: Localized = {
  en: "This page is for everyone who has to defend a figure from the app: in a referral, an audit or a discussion with a colleague. It recalculates one site by hand, says where each input comes from and what is not known, and gives you a text for the file.",
  de: "Diese Seite ist für alle, die eine Zahl aus der App vertreten müssen: in einer Vorlage, einer Revision oder im Gespräch mit Kolleginnen und Kollegen. Sie rechnet einen Standort von Hand nach, sagt, woher jeder Eingangswert kommt und was nicht bekannt ist, und gibt dir einen Text für die Akte.",
  fr: "Cette page s’adresse à toute personne qui doit défendre un chiffre de l’application : dans un dossier soumis pour accord, un audit ou une discussion avec un collègue. Elle recalcule un site à la main, indique l’origine de chaque donnée et ce qui n’est pas connu, et vous donne un texte pour le dossier.",
};

const SECTIONS: Section[] = [
  {
    id: "worked-example",
    title: { en: "One site, calculated by hand", de: "Ein Standort, von Hand gerechnet", fr: "Un site, calculé à la main" },
    body: {
      en: [
        "The site detail prints the calculation under “How it is calculated”. The example is Autohaus Weinheim from a sample portfolio: 297 vehicles counted, €28,000 per vehicle, a deductible of €1,000 and a maximum indemnity of €1,000,000. Name and contract data in the picture are made up.",
        "The app shows λ rounded to 0.00236. The table value for postcode 69469 is 0.002356. If you calculate with the rounded number you get €3,301 instead of €3,295; that is rounding, not an error.",
      ],
      de: [
        "Das Standortdetail druckt die Rechnung unter „So wird gerechnet“ aus. Das Beispiel ist das Autohaus Weinheim aus einem Musterportfolio: 297 gezählte Fahrzeuge, 28.000 € je Fahrzeug, 1.000 € Selbstbehalt und 1.000.000 € Höchstentschädigung. Name und Vertragsdaten im Bild sind erfunden.",
        "Die App zeigt λ gerundet als 0,00236. Der Tabellenwert der Postleitzahl 69469 ist 0,002356. Rechnest du mit der gerundeten Zahl, kommst du auf 3.301 € statt 3.295 €; das ist Rundung, kein Fehler.",
      ],
      fr: [
        "Le détail du site affiche le calcul sous « Mode de calcul ». L’exemple est l’Autohaus Weinheim d’un portefeuille d’exemple : 297 véhicules comptés, 28 000 € par véhicule, une franchise de 1 000 € et une indemnité maximale de 1 000 000 €. Le nom et les données de contrat de l’image sont fictifs.",
        "L’application affiche λ arrondi à 0,00236. La valeur du tableau pour le code postal 69469 est 0,002356. En calculant avec le nombre arrondi, vous obtenez 3 301 € au lieu de 3 295 € ; c’est un arrondi, pas une erreur.",
      ],
    },
    figure: {
      shot: "eal-breakdown",
      caption: {
        en: "The calculation in the site detail, with “Where the values come from” open.",
        de: "Die Rechnung im Standortdetail, „Woher die Werte kommen“ ist geöffnet.",
        fr: "Le calcul dans le détail du site, « D’où viennent les valeurs » est ouvert.",
      },
      legend: {
        en: [
          "The gross EAL: vehicles × frequency × mean loss per damaged vehicle.",
          "The net EAL after deductible and maximum indemnity.",
          "The loss scenario: 15 % of the exposure, gross and net.",
          "The source of each input: count, zone, λ and calibration status.",
        ],
        de: [
          "Die Brutto-EAL: Fahrzeuge × Frequenz × mittlerer Schaden je beschädigtem Fahrzeug.",
          "Die Netto-EAL nach Selbstbehalt und Höchstentschädigung.",
          "Das Schadenszenario: 15 % des Exposures, brutto und netto.",
          "Die Herkunft jedes Eingangswerts: Zählung, Zone, λ und Kalibrierungsstatus.",
        ],
        fr: [
          "L’EAL brute : véhicules × fréquence × dommage moyen par véhicule endommagé.",
          "L’EAL nette après franchise et indemnité maximale.",
          "Le scénario de sinistre : 15 % de l’exposition, brut et net.",
          "L’origine de chaque donnée : comptage, zone, λ et statut de calibrage.",
        ],
      },
    },
    table: {
      head: {
        en: ["Step", "Calculation", "Result"],
        de: ["Schritt", "Rechnung", "Ergebnis"],
        fr: ["Étape", "Calcul", "Résultat"],
      },
      rows: {
        en: [
          ["Exposure", "297 × €28,000", "€8,316,000"],
          ["Mean loss per damaged vehicle", "0.5 × €2,119 + 0.39975 × €5,621 + 0.10025 × €13,991", "€4,709"],
          ["Gross EAL", "297 × 0.002356 × €4,709", "€3,295 per year"],
          ["Loss scenario, gross", "€8,316,000 × 15 %", "€1,247,400"],
          ["Loss scenario, net", "€1,247,400 − €1,000, at most €1,000,000", "€1,000,000"],
        ],
        de: [
          ["Exposure", "297 × 28.000 €", "8.316.000 €"],
          ["Mittlerer Schaden je beschädigtem Fahrzeug", "0,5 × 2.119 € + 0,39975 × 5.621 € + 0,10025 × 13.991 €", "4.709 €"],
          ["Brutto-EAL", "297 × 0,002356 × 4.709 €", "3.295 € pro Jahr"],
          ["Schadenszenario brutto", "8.316.000 € × 15 %", "1.247.400 €"],
          ["Schadenszenario netto", "1.247.400 € − 1.000 €, höchstens 1.000.000 €", "1.000.000 €"],
        ],
        fr: [
          ["Exposition", "297 × 28 000 €", "8 316 000 €"],
          ["Dommage moyen par véhicule endommagé", "0,5 × 2 119 € + 0,39975 × 5 621 € + 0,10025 × 13 991 €", "4 709 €"],
          ["EAL brute", "297 × 0,002356 × 4 709 €", "3 295 € par an"],
          ["Scénario de sinistre brut", "8 316 000 € × 15 %", "1 247 400 €"],
          ["Scénario de sinistre net", "1 247 400 € − 1 000 €, au plus 1 000 000 €", "1 000 000 €"],
        ],
      },
    },
  },
  {
    id: "net-by-class",
    title: { en: "The net EAL, class by class", de: "Die Netto-EAL, Klasse für Klasse", fr: "L’EAL nette, classe par classe" },
    body: {
      en: [
        "The net EAL is not “gross minus deductible”. The app applies the deductible and the maximum indemnity to each of the three damage classes and only then averages them.",
        "In the example the maximum indemnity cuts the medium and the large class. Weighted with p the three net losses give €814,172. Times 0.002356 that is €1,918 per year.",
        "The method assumes that a hail event damages all 297 vehicles. If it hits only some of them, the loss per event is smaller and the deductible takes a larger share.",
      ],
      de: [
        "Die Netto-EAL ist nicht „brutto minus Selbstbehalt“. Die App wendet Selbstbehalt und Höchstentschädigung auf jede der drei Schadenklassen an und bildet erst danach den Durchschnitt.",
        "Im Beispiel kappt die Höchstentschädigung die mittlere und die große Klasse. Mit p gewichtet ergeben die drei Nettoschäden 814.172 €. Mal 0,002356 sind das 1.918 € pro Jahr.",
        "Das Verfahren nimmt an, dass ein Hagelereignis alle 297 Fahrzeuge beschädigt. Trifft es nur einen Teil, ist der Schaden je Ereignis kleiner und der Selbstbehalt nimmt einen größeren Anteil weg.",
      ],
      fr: [
        "L’EAL nette n’est pas « le brut moins la franchise ». L’application applique la franchise et l’indemnité maximale à chacune des trois classes de dommage, puis seulement calcule la moyenne.",
        "Dans l’exemple, l’indemnité maximale plafonne la classe moyenne et la grande. Pondérés par p, les trois sinistres nets donnent 814 172 €. Multipliés par 0,002356, cela fait 1 918 € par an.",
        "La méthode suppose qu’un épisode de grêle endommage les 297 véhicules. S’il n’en touche qu’une partie, le sinistre par épisode est plus petit et la franchise en retire une plus grande part.",
      ],
    },
    table: {
      head: {
        en: ["Class", "Share p", "Loss if all vehicles are hit", "After deductible and maximum indemnity"],
        de: ["Klasse", "Anteil p", "Schaden, wenn alle Fahrzeuge getroffen sind", "Nach Selbstbehalt und Höchstentschädigung"],
        fr: ["Classe", "Part p", "Sinistre si tous les véhicules sont touchés", "Après franchise et indemnité maximale"],
      },
      rows: {
        en: [
          ["Small", "50 %", "297 × €2,119 = €629,343", "€628,343"],
          ["Medium", "39.975 %", "297 × €5,621 = €1,669,437", "€1,000,000"],
          ["Large", "10.025 %", "297 × €13,991 = €4,155,327", "€1,000,000"],
        ],
        de: [
          ["Klein", "50 %", "297 × 2.119 € = 629.343 €", "628.343 €"],
          ["Mittel", "39,975 %", "297 × 5.621 € = 1.669.437 €", "1.000.000 €"],
          ["Groß", "10,025 %", "297 × 13.991 € = 4.155.327 €", "1.000.000 €"],
        ],
        fr: [
          ["Petit", "50 %", "297 × 2 119 € = 629 343 €", "628 343 €"],
          ["Moyen", "39,975 %", "297 × 5 621 € = 1 669 437 €", "1 000 000 €"],
          ["Grand", "10,025 %", "297 × 13 991 € = 4 155 327 €", "1 000 000 €"],
        ],
      },
    },
  },
  {
    id: "two-tables",
    title: { en: "Zone table and postcode table", de: "Zonentabelle und PLZ-Tabelle", fr: "Tableau des zones et tableau par code postal" },
    body: {
      en: [
        "The app holds two separate tables per postcode, and a site can look different in each. The hail zone colors the map and triggers notices. The λ of the postcode drives the EAL.",
        "The two do not have to agree. In the sample portfolios Autohaus Zwickau lies in zone 2 with λ 0.00832, and Autohaus Oberhaching in zone 6 with λ 0.00842. The zones are four apart, the EAL per vehicle is almost the same. Rank sites by EAL, not by zone, when you compare expected loss.",
        "The app takes λ from the first of these sources that has a value: a connected hail provider, a zone λ you changed, the postcode table, the default of the zone. “Where the values come from” in the site detail names the source used.",
      ],
      de: [
        "Die App führt zwei getrennte Tabellen je Postleitzahl, und ein Standort kann in beiden verschieden aussehen. Die Hagelzone färbt die Karte und löst Hinweise aus. Das λ der Postleitzahl bestimmt die EAL.",
        "Beide müssen nicht zusammenpassen. In den Musterportfolios liegt das Autohaus Zwickau in Zone 2 mit λ 0,00832 und das Autohaus Oberhaching in Zone 6 mit λ 0,00842. Die Zonen liegen vier Stufen auseinander, die EAL je Fahrzeug ist fast gleich. Ordne Standorte nach EAL, nicht nach Zone, wenn du erwartete Schäden vergleichst.",
        "Die App nimmt λ aus der ersten dieser Quellen, die einen Wert hat: angebundener Hagelanbieter, geändertes λ der Zone, PLZ-Tabelle, Standardwert der Zone. „Woher die Werte kommen“ im Standortdetail nennt die verwendete Quelle.",
      ],
      fr: [
        "L’application contient deux tableaux distincts par code postal, et un site peut y apparaître différemment. La zone de grêle colore la carte et déclenche les notes. Le λ du code postal détermine l’EAL.",
        "Les deux ne concordent pas forcément. Dans les portefeuilles d’exemple, l’Autohaus Zwickau est en zone 2 avec un λ de 0,00832, et l’Autohaus Oberhaching en zone 6 avec un λ de 0,00842. Quatre zones les séparent, mais l’EAL par véhicule est presque la même. Classez les sites par EAL, pas par zone, pour comparer des pertes attendues.",
        "L’application prend λ dans la première de ces sources qui a une valeur : fournisseur de grêle connecté, λ de zone modifié, tableau par code postal, valeur par défaut de la zone. « D’où viennent les valeurs » dans le détail du site indique la source utilisée.",
      ],
    },
    table: {
      head: {
        en: ["", "Hail zone", "λ of the postcode"],
        de: ["", "Hagelzone", "λ der Postleitzahl"],
        fr: ["", "Zone de grêle", "λ du code postal"],
      },
      rows: {
        en: [
          ["What it is", "Six classes, 1 to 6", "Hail damages per vehicle and year"],
          ["Coverage", "8,183 German postcodes", "8,321 German postcodes"],
          ["As of", "2024", "Prices of 2025; observation period not documented"],
          ["Origin", "The app’s own zoning model; derivation not documented", "Supplied postcode loss table; data source not documented"],
          ["Drives", "Map color, hazard level, score, zone notices, capacity per zone", "EAL gross and net, rank, share of the portfolio EAL"],
          ["Without a value", "Estimate from weather data, marked “≈”", "Default of the zone, for example 0.0021 in zone 2"],
        ],
        de: [
          ["Was es ist", "Sechs Klassen, 1 bis 6", "Hagelschäden je Fahrzeug und Jahr"],
          ["Abdeckung", "8.183 deutsche Postleitzahlen", "8.321 deutsche Postleitzahlen"],
          ["Stand", "2024", "Preise von 2025; Beobachtungszeitraum nicht dokumentiert"],
          ["Herkunft", "Eigenes Zonierungsmodell der App; Herleitung nicht dokumentiert", "Gelieferte PLZ-Schadentabelle; Datenquelle nicht dokumentiert"],
          ["Bestimmt", "Kartenfarbe, Gefährdungsstufe, Score, Zonenhinweise, Kapazität je Zone", "EAL brutto und netto, Rang, Anteil an der Portfolio-EAL"],
          ["Ohne Wert", "Schätzung aus Wetterdaten, mit „≈“ markiert", "Standardwert der Zone, etwa 0,0021 in Zone 2"],
        ],
        fr: [
          ["Ce que c’est", "Six classes, de 1 à 6", "Dommages de grêle par véhicule et par an"],
          ["Couverture", "8 183 codes postaux allemands", "8 321 codes postaux allemands"],
          ["État", "2024", "Prix de 2025 ; période d’observation non documentée"],
          ["Origine", "Modèle de zonage propre à l’application ; méthode non documentée", "Tableau de sinistres par code postal fourni ; source de données non documentée"],
          ["Détermine", "Couleur sur la carte, niveau d’aléa, score, notes de zone, capacité par zone", "EAL brute et nette, rang, part de l’EAL du portefeuille"],
          ["Sans valeur", "Estimation d’après des données météo, marquée « ≈ »", "Valeur par défaut de la zone, par exemple 0,0021 en zone 2"],
        ],
      },
    },
  },
  {
    id: "what-lambda-means",
    title: { en: "What λ says and what it does not", de: "Was λ sagt und was nicht", fr: "Ce que dit λ et ce qu’il ne dit pas" },
    body: {
      en: [
        "λ is an average damage rate: how many hail damages one vehicle in this postcode has per year. 0.002356 means about 2.4 damages per 1,000 vehicles and year.",
        "λ is not a rate for vehicles on a dealer’s lot. They stand in the open and close together, and one storm hits them all at once. The table does not separate this, so the EAL of a lot can be too low. By how much is not known.",
        "1 ÷ λ is not a return period. 1 ÷ 0.002356 = 424 does not mean that hail hits the lot every 424 years. It says nothing about how often a storm passes the site.",
      ],
      de: [
        "λ ist eine mittlere Schadenrate: wie viele Hagelschäden ein Fahrzeug in dieser Postleitzahl pro Jahr hat. 0,002356 heißt rund 2,4 Schäden je 1.000 Fahrzeuge und Jahr.",
        "λ ist keine Rate für Fahrzeuge auf einem Händlergelände. Sie stehen im Freien und dicht beieinander, und ein Unwetter trifft sie alle zugleich. Die Tabelle trennt das nicht, die EAL eines Geländes kann also zu niedrig sein. Um wie viel, ist nicht bekannt.",
        "1 ÷ λ ist keine Wiederkehrperiode. 1 ÷ 0,002356 = 424 heißt nicht, dass Hagel das Gelände alle 424 Jahre trifft. Es sagt nichts darüber, wie oft ein Unwetter am Standort vorbeizieht.",
      ],
      fr: [
        "λ est un taux moyen de dommage : combien de dommages de grêle un véhicule de ce code postal subit par an. 0,002356 correspond à environ 2,4 dommages pour 1 000 véhicules par an.",
        "λ n’est pas un taux pour les véhicules d’un parc de concessionnaire. Ils sont en plein air, serrés, et un même orage les touche tous à la fois. Le tableau ne distingue pas ce cas, l’EAL d’un terrain peut donc être trop basse. De combien, on ne le sait pas.",
        "1 ÷ λ n’est pas une période de retour. 1 ÷ 0,002356 = 424 ne signifie pas que la grêle touche le terrain tous les 424 ans. Cela ne dit rien de la fréquence à laquelle un orage passe sur le site.",
      ],
    },
  },
  {
    id: "vehicle-value",
    title: { en: "Why the vehicle value hardly moves the EAL", de: "Warum der Fahrzeugwert die EAL kaum bewegt", fr: "Pourquoi la valeur du véhicule modifie peu l’EAL" },
    body: {
      en: [
        "S is a loss amount in euros, not a percentage of the value. A dearer vehicle therefore raises the exposure and the loss scenario, but not the EAL. The value only caps S: a damage never costs more than the vehicle is worth.",
        "With the defaults the cap acts below €13,991 per vehicle, the loss of the large class. For new or premium vehicles the EAL may be too low, because their repair costs are not modeled.",
      ],
      de: [
        "S ist ein Schaden in Euro, kein Prozentsatz des Werts. Ein teureres Fahrzeug erhöht also Exposure und Schadenszenario, aber nicht die EAL. Der Wert begrenzt S nur nach oben: Ein Schaden kostet nie mehr, als das Fahrzeug wert ist.",
        "Mit den Vorgaben greift die Grenze unter 13.991 € je Fahrzeug, dem Schaden der großen Klasse. Bei Neuwagen oder teuren Marken kann die EAL zu niedrig sein, weil ihre Reparaturkosten nicht abgebildet sind.",
      ],
      fr: [
        "S est un montant en euros, pas un pourcentage de la valeur. Un véhicule plus cher augmente donc l’exposition et le scénario de sinistre, mais pas l’EAL. La valeur ne fait que plafonner S : un dommage ne coûte jamais plus que la valeur du véhicule.",
        "Avec les valeurs par défaut, le plafond agit sous 13 991 € par véhicule, le dommage de la grande classe. Pour des véhicules neufs ou haut de gamme, l’EAL peut être trop basse, car leurs coûts de réparation ne sont pas modélisés.",
      ],
    },
    table: {
      head: {
        en: ["Autohaus Zwickau, 23 vehicles", "Exposure", "Loss scenario 15 %", "EAL"],
        de: ["Autohaus Zwickau, 23 Fahrzeuge", "Exposure", "Schadenszenario 15 %", "EAL"],
        fr: ["Autohaus Zwickau, 23 véhicules", "Exposition", "Scénario de sinistre 15 %", "EAL"],
      },
      rows: {
        en: [
          ["€8,000 per vehicle", "€184,000", "€27,600", "€787"],
          ["€32,000 per vehicle", "€736,000", "€110,400", "€902"],
          ["€60,000 per vehicle", "€1,380,000", "€207,000", "€902"],
        ],
        de: [
          ["8.000 € je Fahrzeug", "184.000 €", "27.600 €", "787 €"],
          ["32.000 € je Fahrzeug", "736.000 €", "110.400 €", "902 €"],
          ["60.000 € je Fahrzeug", "1.380.000 €", "207.000 €", "902 €"],
        ],
        fr: [
          ["8 000 € par véhicule", "184 000 €", "27 600 €", "787 €"],
          ["32 000 € par véhicule", "736 000 €", "110 400 €", "902 €"],
          ["60 000 € par véhicule", "1 380 000 €", "207 000 €", "902 €"],
        ],
      },
    },
  },
  {
    id: "count-error",
    title: { en: "How a counting error carries through", de: "Wie sich ein Zählfehler fortsetzt", fr: "Comment une erreur de comptage se propage" },
    body: {
      en: [
        "Exposure and gross EAL are proportional to the count: 10 % too few vehicles mean 10 % too little of both. The net EAL moves less once the maximum indemnity cuts the loss.",
        "On 60 test lots the count was off by [5.2 vehicles on average](detection-model#accuracy). At Autohaus Weinheim 5 vehicles more or less are €140,000 of exposure and about €55 of EAL. The choice of λ matters far more: within zone 2 the postcode values run from 0.0002 to 0.0100.",
        "Check the count by hand where a site is large, where the image is old, or where the sum insured and the count differ a lot.",
      ],
      de: [
        "Exposure und Brutto-EAL sind proportional zur Zählung: 10 % zu wenig Fahrzeuge heißt 10 % zu wenig von beidem. Die Netto-EAL bewegt sich weniger, sobald die Höchstentschädigung den Schaden kappt.",
        "Auf 60 Testgeländen lag die Zählung im Mittel [5,2 Fahrzeuge](detection-model#accuracy) daneben. Beim Autohaus Weinheim sind 5 Fahrzeuge mehr oder weniger 140.000 € Exposure und rund 55 € EAL. Viel stärker wirkt die Wahl von λ: Innerhalb der Zone 2 reichen die PLZ-Werte von 0,0002 bis 0,0100.",
        "Prüfe die Zählung von Hand, wo ein Standort groß ist, das Bild alt ist oder Versicherungssumme und Zählung weit auseinanderliegen.",
      ],
      fr: [
        "L’exposition et l’EAL brute sont proportionnelles au comptage : 10 % de véhicules en moins signifient 10 % de moins pour les deux. L’EAL nette varie moins dès que l’indemnité maximale plafonne le sinistre.",
        "Sur 60 terrains de test, le comptage s’écartait en moyenne de [5,2 véhicules](detection-model#accuracy). Pour l’Autohaus Weinheim, 5 véhicules de plus ou de moins représentent 140 000 € d’exposition et environ 55 € d’EAL. Le choix de λ pèse bien plus : au sein de la zone 2, les valeurs par code postal vont de 0,0002 à 0,0100.",
        "Vérifiez le comptage à la main lorsqu’un site est grand, que l’image est ancienne ou que la somme assurée et le comptage divergent beaucoup.",
      ],
    },
  },
  {
    id: "what-is-known",
    title: { en: "What is measured, assumed and missing", de: "Was gemessen, angenommen und offen ist", fr: "Ce qui est mesuré, supposé et manquant" },
    body: {
      en: [
        "Only the vehicle count has a measured accuracy. The hail values are defaults without a documented source, so the app does not call them calibrated.",
        "The app calculates no uncertainty range for the EAL, no PML and no loss for a return period. The range shown after counting archived images is the range of the stock over time, not a confidence interval.",
      ],
      de: [
        "Nur für die Fahrzeugzählung ist eine Genauigkeit gemessen. Die Hagelwerte sind Standardwerte ohne dokumentierte Quelle, deshalb nennt die App sie nicht kalibriert.",
        "Die App rechnet keine Unsicherheitsspanne für die EAL, kein PML und keinen Schaden für eine Wiederkehrperiode. Die Spanne nach dem Zählen archivierter Bilder ist die Spanne des Bestands über die Zeit, kein Konfidenzintervall.",
      ],
      fr: [
        "Seul le comptage des véhicules a une précision mesurée. Les valeurs de grêle sont des valeurs par défaut sans source documentée ; l’application ne les dit donc pas calibrées.",
        "L’application ne calcule ni fourchette d’incertitude pour l’EAL, ni PML, ni sinistre pour une période de retour. La fourchette affichée après le comptage d’images archivées est celle du stock dans le temps, pas un intervalle de confiance.",
      ],
    },
    table: {
      head: {
        en: ["Input", "Standing"],
        de: ["Eingangswert", "Wie gut belegt"],
        fr: ["Donnée", "Niveau de preuve"],
      },
      rows: {
        en: [
          ["Vehicle count", "Measured on 60 test lots in Germany; a snapshot of the image date"],
          ["Lot boundary", "From cadastre, map data or vehicles; an estimate until you confirm it"],
          ["Hail zone", "Own model, 2024; derivation not documented"],
          ["λ, p and S", "Defaults from a loss table; source, period and treatment of deductibles not documented"],
          ["Value per vehicle", "Your entry, or the default of €25,000"],
          ["Damage rate of the loss scenario", "An assumption of 15 %, not derived from claims"],
          ["Hail nets, roofs, moved vehicles", "Not in the calculation. An answer to a site question changes no figure."],
        ],
        de: [
          ["Fahrzeugzahl", "Auf 60 Testgeländen in Deutschland gemessen; Momentaufnahme des Bilddatums"],
          ["Grundstücksgrenze", "Aus Kataster, Kartendaten oder Fahrzeugen; eine Schätzung, bis du sie bestätigst"],
          ["Hagelzone", "Eigenes Modell, 2024; Herleitung nicht dokumentiert"],
          ["λ, p und S", "Standardwerte aus einer Schadentabelle; Quelle, Zeitraum und Umgang mit Selbstbehalten nicht dokumentiert"],
          ["Wert je Fahrzeug", "Deine Eingabe oder die Vorgabe von 25.000 €"],
          ["Schadensatz des Schadenszenarios", "Eine Annahme von 15 %, nicht aus Schäden abgeleitet"],
          ["Hagelnetze, Dächer, umgestellte Fahrzeuge", "Nicht in der Rechnung. Eine Antwort auf eine Standortfrage ändert keine Zahl."],
        ],
        fr: [
          ["Nombre de véhicules", "Mesuré sur 60 terrains de test en Allemagne ; un instantané à la date de l’image"],
          ["Limite du terrain", "Issue du cadastre, de données cartographiques ou des véhicules ; une estimation tant que vous ne l’avez pas confirmée"],
          ["Zone de grêle", "Modèle propre, 2024 ; méthode non documentée"],
          ["λ, p et S", "Valeurs par défaut d’un tableau de sinistres ; source, période et traitement des franchises non documentés"],
          ["Valeur par véhicule", "Votre saisie, ou la valeur par défaut de 25 000 €"],
          ["Taux de dommage du scénario", "Une hypothèse de 15 %, non tirée de sinistres"],
          ["Filets anti-grêle, toits, véhicules déplacés", "Hors du calcul. Une réponse à une question sur le site ne change aucun chiffre."],
        ],
      },
    },
  },
  {
    id: "confidence",
    title: { en: "What “Result confidence” means", de: "Was „Konfidenz Ergebnis“ bedeutet", fr: "Ce que signifie « Confiance résultat »" },
    body: {
      en: [
        "It rates how good the data behind a result is, from 0 to 100 %. It is not a probability that the EAL is right. The site detail calls the same figure “Risk model confidence”.",
        "The app averages the confidence of the sources used. The weakest link of the hail calculation and, until the values are calibrated, 60 % are the ceiling. That is why most sites show exactly 60 %. A clearly lower value points to a missing count, an estimated zone or an uncertain boundary.",
      ],
      de: [
        "Sie bewertet, wie gut die Daten hinter einem Ergebnis sind, von 0 bis 100 %. Sie ist keine Wahrscheinlichkeit, dass die EAL stimmt. Im Standortdetail heißt dieselbe Zahl „Sicherheit des Risikomodells“.",
        "Die App mittelt die Konfidenz der verwendeten Quellen. Obergrenze sind das schwächste Glied der Hagelrechnung und, solange die Werte nicht kalibriert sind, 60 %. Deshalb zeigen die meisten Standorte genau 60 %. Ein deutlich kleinerer Wert weist auf eine fehlende Zählung, eine geschätzte Zone oder eine unsichere Grenze hin.",
      ],
      fr: [
        "Elle évalue la qualité des données derrière un résultat, de 0 à 100 %. Ce n’est pas la probabilité que l’EAL soit juste. Le détail du site appelle le même chiffre « Confiance du modèle de risque ».",
        "L’application fait la moyenne de la confiance des sources utilisées. Le maillon le plus faible du calcul de grêle et, tant que les valeurs ne sont pas calibrées, 60 % en sont le plafond. C’est pourquoi la plupart des sites affichent exactement 60 %. Une valeur nettement plus basse signale un comptage manquant, une zone estimée ou une limite incertaine.",
      ],
    },
  },
  {
    id: "markers",
    title: { en: "Markers and what to do about them", de: "Kennzeichen und was du tun kannst", fr: "Mentions et que faire" },
    body: {
      en: ["The app marks every figure that rests on an estimate, a substitute or an old state. The table lists the markers you meet most often. None of them is a decision about the risk."],
      de: ["Die App kennzeichnet jede Zahl, die auf einer Schätzung, einem Ersatz oder einem alten Stand beruht. Die Tabelle nennt die häufigsten Kennzeichen. Keines davon ist eine Entscheidung über das Risiko."],
      fr: ["L’application signale chaque chiffre qui repose sur une estimation, un substitut ou un état ancien. Le tableau liste les mentions les plus fréquentes. Aucune n’est une décision sur le risque."],
    },
    table: {
      head: {
        en: ["You see", "It means", "What to do"],
        de: ["Du siehst", "Es bedeutet", "Was du tun kannst"],
        fr: ["Vous voyez", "Cela signifie", "Que faire"],
      },
      rows: {
        en: [
          ["“≈” at a zone", "Zone estimated from weather data, no postcode zone", "Check address and postcode"],
          ["“No zone, no weather service”", "Neutral placeholder, not an estimate", "Treat zone and EAL as missing"],
          ["“no EAL · not counted”", "The exposure is the sum insured; no vehicles are counted", "Count the site or enter the number"],
          ["“not counted, image unavailable”", "No aerial image could be loaded. This is not a count of 0", "Re-analyze later or enter the number"],
          ["“area-based estimate”", "No detection model: lot area ÷ 25 m²", "Install the model and re-analyze"],
          ["“Check boundary”", "The boundary is uncertain; the reason stands next to it", "Confirm or correct it"],
          ["“Estimated boundary (circle)”", "No parcel found, only a circle around the point", "Draw the boundary"],
          ["“provisional”", "Not all sites are analyzed, or points are still open", "Finish the analysis and the review queue"],
          ["“fallback method”, “Fallback source used”", "A substitute stands in for the preferred source", "See “Sources & history” for which one"],
          ["“uncalibrated default values”", "λ, p and S are the defaults", "Quote the EAL only as a screening figure"],
          ["“scored with an older risk model”", "The figures come from an earlier model version", "Choose “Recalculate”"],
          ["“scored with other parameters than the current ones”", "A recalculation failed", "Choose “Recalculate”"],
          ["“Own model, not verified”", "The count comes from a model your team loaded", "Check the count by hand"],
          ["“Boundary sources do not sufficiently agree”", "A second source was compared, and the two outlines overlap by less than 35 %", "Alone no reason to check; go by “Check boundary”"],
          ["“Weakest assumptions”", "Fixed rules name where the result is most likely wrong", "Start with the points marked “decisive”"],
        ],
        de: [
          ["„≈“ an einer Zone", "Zone aus Wetterdaten geschätzt, keine PLZ-Zone", "Adresse und Postleitzahl prüfen"],
          ["„Keine Zone, kein Wetterdienst“", "Neutraler Platzhalter, keine Schätzung", "Zone und EAL als fehlend behandeln"],
          ["„keine EAL · nicht gezählt“", "Das Exposure ist die Versicherungssumme; es sind keine Fahrzeuge gezählt", "Standort zählen oder Zahl eintragen"],
          ["„nicht gezählt, Luftbild nicht verfügbar“", "Kein Luftbild war ladbar. Das ist keine Zählung von 0", "Später neu analysieren oder Zahl eintragen"],
          ["„flächenbasierte Schätzung“", "Kein Erkennungsmodell: Grundstücksfläche ÷ 25 m²", "Modell installieren und neu analysieren"],
          ["„Grenze prüfen“", "Die Grenze ist unsicher; der Grund steht daneben", "Bestätigen oder korrigieren"],
          ["„Geschätzte Grenze (Kreis)“", "Kein Flurstück gefunden, nur ein Kreis um den Punkt", "Grenze zeichnen"],
          ["„vorläufig“", "Noch nicht alle Standorte analysiert oder noch Punkte offen", "Analyse und Prüfliste abschließen"],
          ["„Ersatzverfahren“, „Rückfallquelle verwendet“", "Ein Ersatz steht für die bevorzugte Quelle", "Welcher, steht unter „Quellen & Verlauf“"],
          ["„nicht kalibrierte Standardwerte“", "λ, p und S sind die Vorgaben", "EAL nur als Screening-Zahl zitieren"],
          ["„mit einem älteren Risikomodell berechnet“", "Die Zahlen stammen aus einer früheren Modellversion", "„Neu berechnen“ wählen"],
          ["„mit anderen Parametern berechnet als den aktuellen“", "Eine Neuberechnung ist fehlgeschlagen", "„Neu berechnen“ wählen"],
          ["„Eigenes Modell, nicht geprüft“", "Die Zählung stammt aus einem Modell, das euer Team geladen hat", "Zählung von Hand prüfen"],
          ["„Grenzquellen stimmen nicht ausreichend überein“", "Eine zweite Quelle wurde verglichen, und beide Grenzen überschneiden sich zu weniger als 35 %", "Allein kein Prüfgrund; richte dich nach „Grenze prüfen“"],
          ["„Schwächste Annahmen“", "Feste Regeln nennen, wo das Ergebnis am ehesten falsch liegt", "Mit den als „tragend“ markierten Punkten beginnen"],
        ],
        fr: [
          ["« ≈ » devant une zone", "Zone estimée d’après des données météo, pas de zone par code postal", "Vérifier l’adresse et le code postal"],
          ["« Pas de zone, pas de service météo »", "Valeur neutre, pas une estimation", "Considérer zone et EAL comme manquantes"],
          ["« pas d’EAL · non compté »", "L’exposition est la somme assurée ; aucun véhicule n’est compté", "Compter le site ou saisir le nombre"],
          ["« non compté, image indisponible »", "Aucune image aérienne n’a pu être chargée. Ce n’est pas un comptage de 0", "Relancer l’analyse plus tard ou saisir le nombre"],
          ["« estimation basée sur la surface »", "Pas de modèle de détection : surface du terrain ÷ 25 m²", "Installer le modèle et relancer l’analyse"],
          ["« Vérifier la limite »", "La limite est incertaine ; le motif est indiqué à côté", "La confirmer ou la corriger"],
          ["« Limite estimée (cercle) »", "Aucune parcelle trouvée, seulement un cercle autour du point", "Tracer la limite"],
          ["« provisoire »", "Tous les sites ne sont pas analysés, ou des points restent ouverts", "Terminer l’analyse et la file de vérification"],
          ["« méthode de repli », « Source de repli utilisée »", "Un substitut remplace la source préférée", "Voir laquelle sous « Sources & historique »"],
          ["« valeurs par défaut non calibrées »", "λ, p et S sont les valeurs par défaut", "Ne citer l’EAL que comme chiffre de screening"],
          ["« calculé avec un ancien modèle de risque »", "Les chiffres viennent d’une version antérieure du modèle", "Choisir « Recalculer »"],
          ["« calculé avec d’autres paramètres que les paramètres actuels »", "Un recalcul a échoué", "Choisir « Recalculer »"],
          ["« Modèle personnel, non vérifié »", "Le comptage vient d’un modèle chargé par votre équipe", "Vérifier le comptage à la main"],
          ["« Les sources de limites ne concordent pas suffisamment »", "Une deuxième source a été comparée, et les deux contours se recouvrent à moins de 35 %", "Seule, pas une raison de vérifier ; suivez « Vérifier la limite »"],
          ["« Hypothèses les plus fragiles »", "Des règles fixes indiquent où le résultat risque le plus d’être faux", "Commencer par les points marqués « décisif »"],
        ],
      },
    },
  },
  {
    id: "version-trail",
    title: { en: "Which versions belong to a figure", de: "Welche Versionen zu einer Zahl gehören", fr: "Quelles versions accompagnent un chiffre" },
    body: {
      en: [
        "To repeat a figure later you need five details. The site report carries all of them. The Excel, PDF and HTML exports print the versions in their method notes. The CSV has all five in columns, for each site.",
        "The parameter ID is a short code such as `p1-1cv4zwm`. It is formed from all parameters that enter the score, including the site’s own value per vehicle. Two results with the same risk model and the same ID were calculated with the same assumptions. The ID cannot be read back into values, so keep the list of values too: the Excel report prints λ, p, S and the value per vehicle in its method notes.",
      ],
      de: [
        "Um eine Zahl später zu wiederholen, brauchst du fünf Angaben. Der Standortbericht enthält alle. Excel-, PDF- und HTML-Export drucken die Versionen in den Methodenhinweisen. Die CSV hat alle fünf als Spalten, je Standort.",
        "Die Parameter-ID ist ein kurzer Code wie `p1-1cv4zwm`. Sie entsteht aus allen Parametern, die in die Bewertung eingehen, auch dem eigenen Wert je Fahrzeug eines Standorts. Zwei Ergebnisse mit demselben Risikomodell und derselben ID beruhen auf denselben Annahmen. Aus der ID lassen sich die Werte nicht zurücklesen, bewahre deshalb auch die Werte auf: Der Excel-Bericht druckt λ, p, S und den Wert je Fahrzeug in den Methodenhinweisen.",
      ],
      fr: [
        "Pour reproduire un chiffre plus tard, il vous faut cinq indications. Le rapport de site les contient toutes. Les exports Excel, PDF et HTML impriment les versions dans leurs notes de méthode. Le CSV a les cinq en colonnes, pour chaque site.",
        "L’ID des paramètres est un code court comme `p1-1cv4zwm`. Il est formé de tous les paramètres qui entrent dans l’évaluation, y compris la valeur par véhicule propre au site. Deux résultats avec le même modèle de risque et le même ID reposent sur les mêmes hypothèses. L’ID ne permet pas de retrouver les valeurs ; conservez donc aussi celles-ci : le rapport Excel imprime λ, p, S et la valeur par véhicule dans ses notes de méthode.",
      ],
    },
    table: {
      head: {
        en: ["Detail", "Example", "Where to find it"],
        de: ["Angabe", "Beispiel", "Wo du sie findest"],
        fr: ["Indication", "Exemple", "Où la trouver"],
      },
      rows: {
        en: [
          ["Risk model", "`screening-0.6.0`", "Header of the site report; column “Model version”"],
          ["Parameter ID", "`p1-1cv4zwm`", "Site report; column “Parameter ID”"],
          ["Image date", "9 September 2023", "Site detail next to the count; column “Image date”"],
          ["App version", "0.8.0", "Header of the site report; last column of the CSV; at the bottom of the sidebar"],
          ["Detection model", "`2026-12-22.2`", "Site report; second-to-last column of the CSV; in the site detail “Vehicle detection model: …”. The active model: Settings → Data sources → “Vehicle detection”"],
        ],
        de: [
          ["Risikomodell", "`screening-0.6.0`", "Kopf des Standortberichts; Spalte „Modellversion“"],
          ["Parameter-ID", "`p1-1cv4zwm`", "Standortbericht; Spalte „Parameter-ID“"],
          ["Bilddatum", "09.09.2023", "Standortdetail neben der Zählung; Spalte „Bilddatum“"],
          ["App-Version", "0.8.0", "Kopf des Standortberichts; letzte Spalte der CSV; unten in der Seitenleiste"],
          ["Erkennungsmodell", "`2026-12-22.2`", "Standortbericht; vorletzte Spalte der CSV; im Standortdetail „Modell der Fahrzeugerkennung: …“. Das aktive Modell: Einstellungen → Datenquellen → „Fahrzeugerkennung“"],
        ],
        fr: [
          ["Modèle de risque", "`screening-0.6.0`", "En-tête du rapport de site ; colonne « Version du modèle »"],
          ["ID des paramètres", "`p1-1cv4zwm`", "Rapport de site ; colonne « ID des paramètres »"],
          ["Date de l’image", "09/09/2023", "Détail du site, à côté du comptage ; colonne « Date de l’image »"],
          ["Version de l’application", "0.8.0", "En-tête du rapport de site ; dernière colonne du CSV ; en bas de la barre latérale"],
          ["Modèle de détection", "`2026-12-22.2`", "Rapport de site ; avant-dernière colonne du CSV ; dans le détail du site « Modèle de détection des véhicules : … ». Le modèle actif : Réglages → Sources de données → « Détection des véhicules »"],
        ],
      },
    },
    after: {
      en: ["A result stays as it was calculated until you change a parameter, edit the site or analyze it again. A newer detection model does not touch old counts. If you update the app or the model in the middle of a portfolio, analyze all sites again so that they stay comparable."],
      de: ["Ein Ergebnis bleibt, wie es gerechnet wurde, bis du einen Parameter änderst, den Standort bearbeitest oder ihn neu analysierst. Ein neueres Erkennungsmodell ändert alte Zählungen nicht. Aktualisierst du App oder Modell mitten in einem Portfolio, analysiere alle Standorte neu, damit sie vergleichbar bleiben."],
      fr: ["Un résultat reste tel qu’il a été calculé tant que vous ne modifiez pas un paramètre, ne changez pas le site ou ne relancez pas son analyse. Un modèle de détection plus récent ne change pas les anciens comptages. Si vous mettez à jour l’application ou le modèle au milieu d’un portefeuille, relancez l’analyse de tous les sites pour qu’ils restent comparables."],
    },
  },
  {
    id: "text-for-the-file",
    title: { en: "Text for the referral file", de: "Text für die Akte", fr: "Texte pour le dossier" },
    body: {
      en: [
        "Copy this text and replace the figures. It names the result, the inputs and the limits in one place.",
        "“Hail screening with Dealership Risk Mapping 0.8.0, risk model screening-0.6.0, parameter ID p1-1cv4zwm. Autohaus Weinheim, 69469 Weinheim: 297 vehicles, counted by detection model 2026-12-22.2 on the aerial image of 9 September 2023, value €28,000 per vehicle (own assumption), exposure €8,316,000. Hail zone 2 (own zoning model, 2024, not a tariff zone). Expected annual hail loss €3,295 gross, about €1,918 net of the €1,000 deductible and the €1,000,000 maximum indemnity. Loss scenario 15 % of the exposure: €1,247,400 gross, €1,000,000 net.",
        "Frequency and severity are default values from a postcode loss table at 2025 prices whose data source is not documented; they are not calibrated. The result is a screening estimate without an uncertainty range and without a return period, not a pricing, reinsurance or underwriting decision. Lot boundary: [confirmed on … / not checked].”",
      ],
      de: [
        "Kopiere diesen Text und ersetze die Zahlen. Er nennt Ergebnis, Eingangswerte und Grenzen an einer Stelle.",
        "„Hagel-Screening mit Dealership Risk Mapping 0.8.0, Risikomodell screening-0.6.0, Parameter-ID p1-1cv4zwm. Autohaus Weinheim, 69469 Weinheim: 297 Fahrzeuge, gezählt mit dem Erkennungsmodell 2026-12-22.2 auf dem Luftbild vom 09.09.2023, Wert 28.000 € je Fahrzeug (eigene Annahme), Exposure 8.316.000 €. Hagelzone 2 (eigenes Zonierungsmodell, 2024, keine Tarifzone). Erwarteter Hagelschaden pro Jahr 3.295 € brutto, rund 1.918 € netto nach 1.000 € Selbstbehalt und 1.000.000 € Höchstentschädigung. Schadenszenario 15 % des Exposures: 1.247.400 € brutto, 1.000.000 € netto.",
        "Häufigkeit und Schadenhöhe sind Standardwerte aus einer PLZ-Schadentabelle zu Preisen von 2025, deren Datenquelle nicht dokumentiert ist; sie sind nicht kalibriert. Das Ergebnis ist eine Screening-Schätzung ohne Unsicherheitsspanne und ohne Wiederkehrperiode, keine Tarif-, Rückversicherungs- oder Zeichnungsentscheidung. Grundstücksgrenze: [bestätigt am … / nicht geprüft].“",
      ],
      fr: [
        "Copiez ce texte et remplacez les chiffres. Il réunit le résultat, les données et les limites.",
        "« Screening grêle avec Dealership Risk Mapping 0.8.0, modèle de risque screening-0.6.0, ID des paramètres p1-1cv4zwm. Autohaus Weinheim, 69469 Weinheim : 297 véhicules, comptés par le modèle de détection 2026-12-22.2 sur l’image aérienne du 09/09/2023, valeur 28 000 € par véhicule (hypothèse propre), exposition 8 316 000 €. Zone de grêle 2 (modèle de zonage propre, 2024, pas une zone tarifaire). Sinistre grêle annuel attendu : 3 295 € brut, environ 1 918 € net de la franchise de 1 000 € et de l’indemnité maximale de 1 000 000 €. Scénario de sinistre à 15 % de l’exposition : 1 247 400 € brut, 1 000 000 € net.",
        "La fréquence et le dommage sont des valeurs par défaut issues d’un tableau de sinistres par code postal aux prix de 2025, dont la source de données n’est pas documentée ; elles ne sont pas calibrées. Le résultat est une estimation de screening sans fourchette d’incertitude ni période de retour, pas une décision de tarification, de réassurance ou de souscription. Limite du terrain : [confirmée le … / non vérifiée]. »",
      ],
    },
  },
  {
    id: "export-fields",
    title: { en: "Export columns that prove a result", de: "Exportspalten, die ein Ergebnis belegen", fr: "Colonnes d’export qui prouvent un résultat" },
    body: {
      en: [
        "The CSV and Excel exports carry the origin of each figure in columns of their own. Filter by them before you pass a list on. The CSV uses the short names, the Excel workbook the headings.",
        "The Excel workbook also has a sheet with the method, the parameters used and the limits. With “Include notes and history in report, Excel and portfolio file” it adds the history of the sites and the parameter changes.",
      ],
      de: [
        "CSV- und Excel-Export führen die Herkunft jeder Zahl in eigenen Spalten. Filtere danach, bevor du eine Liste weitergibst.",
        "Die Excel-Arbeitsmappe hat außerdem ein Blatt mit Methode, verwendeten Parametern und Grenzen. Mit „Notizen und Verlauf in Bericht, Excel und Portfolio-Datei aufnehmen“ kommen der Verlauf der Standorte und die Parameteränderungen dazu.",
      ],
      fr: [
        "Les exports CSV et Excel portent l’origine de chaque chiffre dans des colonnes distinctes. Filtrez-les avant de transmettre une liste.",
        "Le classeur Excel contient aussi une feuille avec la méthode, les paramètres utilisés et les limites. Avec « Inclure notes et historique dans le rapport, Excel et le fichier portefeuille », il ajoute l’historique des sites et les modifications de paramètres.",
      ],
    },
    table: {
      head: {
        en: ["Column", "What it proves"],
        de: ["Spalte", "Was sie belegt"],
        fr: ["Colonne", "Ce qu’elle prouve"],
      },
      rows: {
        en: [
          ["Hail EAL status (`ealStatus`)", "“computed”, “no vehicle count” or “not analyzed”; in the English CSV `ok`, `noCount` or `pending`. An empty EAL is not €0."],
          ["Vehicle source (`vehicleSource`)", "Counted by the model, entered by hand, area estimate, or not counted because no image was available"],
          ["Exposure basis (`exposureSource`)", "Vehicles × value, or the declared sum insured"],
          ["Exposure estimated (`exposureEstimated`)", "Yes when the exposure rests on an area estimate or a circle"],
          ["Hail zone source (`hailZoneSource`)", "Postcode table, provider or estimate"],
          ["Boundary source, confidence and review (`boundarySource`, `boundaryConfidence`, `boundaryReview`)", "Where the boundary comes from and whether a person confirmed it"],
          ["Fallback source used (`fallbackUsed`)", "Yes when any source of the result was a substitute"],
          ["Result confidence (`confidence`)", "See [above](traceability#confidence)"],
          ["Model version (`modelVersion`)", "Version of the risk model, not of the detection model"],
          ["Image date and analysis date (`imageDate`, `analysedAt`)", "When the picture was taken and when the site was analyzed. A later parameter change does not move the analysis date."],
          ["Vehicle detection model and app version (`detectionModel`, `appVersion`)", "Only in the CSV, as the last two columns. The model is empty when no model counted the site; the app version is the one that wrote the file."],
          ["Parameter ID (`parametersId`)", "The set of assumptions behind the row"],
          ["Computed with current parameters (`parametersCurrent`)", "“No” means that this row does not fit the totals; “unknown” marks an older result without a parameter ID"],
          ["Net hail EAL, net loss scenario (`ealNet`, `scenarioLossNetEur`)", "After deductible and maximum indemnity in euros. A deductible stated as text is not applied."],
        ],
        de: [
          ["Status Hagel-EAL", "„berechnet“, „keine Fahrzeugzahl“ oder „nicht analysiert“; in der englischen CSV `ok`, `noCount` oder `pending`. Eine leere EAL ist nicht 0 €."],
          ["Quelle Fahrzeugzahl", "Vom Modell gezählt, von Hand eingetragen, Flächenschätzung oder nicht gezählt, weil kein Bild verfügbar war"],
          ["Herkunft Exposure", "Fahrzeuge × Wert oder die angegebene Versicherungssumme"],
          ["Exposure geschätzt", "Ja, wenn das Exposure auf einer Flächenschätzung oder einem Kreis beruht"],
          ["Quelle Hagelzone", "PLZ-Tabelle, Anbieter oder Schätzung"],
          ["Quelle Grundstücksgrenze, Konfidenz Grenze, Prüfung Grenze", "Woher die Grenze stammt und ob ein Mensch sie bestätigt hat"],
          ["Rückfallquelle verwendet", "Ja, wenn irgendeine Quelle des Ergebnisses ein Ersatz war"],
          ["Konfidenz Ergebnis", "Siehe [oben](traceability#confidence)"],
          ["Modellversion", "Version des Risikomodells, nicht des Erkennungsmodells"],
          ["Bilddatum und Analysedatum", "Wann das Bild aufgenommen und wann der Standort analysiert wurde. Eine spätere Parameteränderung verschiebt das Analysedatum nicht."],
          ["Modell der Fahrzeugerkennung und App-Version", "Nur in der CSV, als letzte beide Spalten. Das Modell ist leer, wenn kein Modell den Standort gezählt hat; die App-Version ist die, mit der die Datei geschrieben wurde."],
          ["Parameter-ID", "Der Satz Annahmen hinter der Zeile"],
          ["Mit aktuellen Parametern gerechnet", "„Nein“ heißt, dass diese Zeile nicht zu den Summen passt; „unbekannt“ steht bei älteren Ergebnissen ohne Parameter-ID"],
          ["Hagel-EAL netto, Schadenszenario netto", "Nach Selbstbehalt und Höchstentschädigung in Euro. Ein als Text angegebener Selbstbehalt ist nicht berücksichtigt."],
        ],
        fr: [
          ["Statut EAL grêle", "« calculée », « aucun nombre de véhicules » ou « non analysé » ; dans le CSV anglais `ok`, `noCount` ou `pending`. Une EAL vide n’est pas 0 €."],
          ["Source nombre de véhicules", "Compté par le modèle, saisi à la main, estimation de surface, ou non compté faute d’image"],
          ["Base de l’exposition", "Véhicules × valeur, ou la somme assurée déclarée"],
          ["Exposition estimée", "Oui si l’exposition repose sur une estimation de surface ou un cercle"],
          ["Source zone de grêle", "Tableau par code postal, fournisseur ou estimation"],
          ["Source limite du terrain, Confiance limite, Contrôle de la limite", "D’où vient la limite et si une personne l’a confirmée"],
          ["Source de repli utilisée", "Oui si une source du résultat était un substitut"],
          ["Confiance résultat", "Voir [plus haut](traceability#confidence)"],
          ["Version du modèle", "Version du modèle de risque, pas du modèle de détection"],
          ["Date de l’image et Date d’analyse", "Quand l’image a été prise et quand le site a été analysé. Une modification ultérieure de paramètre ne change pas la date d’analyse."],
          ["Modèle de détection des véhicules et Version de l’application", "Seulement dans le CSV, dans les deux dernières colonnes. Le modèle est vide si aucun modèle n’a compté le site ; la version est celle de l’application qui a écrit le fichier."],
          ["ID des paramètres", "Le jeu d’hypothèses derrière la ligne"],
          ["Calculé avec les paramètres actuels", "« Non » signifie que cette ligne ne correspond pas aux totaux ; « inconnu » marque un résultat ancien sans ID des paramètres"],
          ["EAL grêle nette, Scénario de sinistre net", "Après franchise et indemnité maximale en euros. Une franchise indiquée sous forme de texte n’est pas prise en compte."],
        ],
      },
    },
    more: { page: "reports", label: { en: "Reports and exports", de: "Berichte und Exporte", fr: "Rapports et exports" } },
  },
];

export const TRACEABILITY_PAGE = sectionsPage(SECTIONS, INTRO);
