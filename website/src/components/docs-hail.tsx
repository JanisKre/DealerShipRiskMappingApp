import { A, Callout, H2 } from "@/components/docs-blocks";
import { type Section, Sections } from "@/components/docs-guide";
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
    body: {
      en: [
        "The hail score (0 to 100) comes, in this order, from a licensed provider you connect, from the hail zone of the postcode, or from an estimate based on weather data.",
        "The postcode zones are the app’s own zoning model: six classes from 1 (very low) to 6 (very high) for 8,183 German postcodes, as of 2024. It is not a GDV zone and not an insurer’s tariff zone, and it describes the regional hazard, not the individual site. The project does not document how the zones were derived. Zones 1 to 6 correspond to the scores 0, 20, 40, 60, 80 and 100.",
        "A site without a postcode zone, for example outside Germany, gets a zone estimated from Open-Meteo weather data: how often the convective energy (CAPE) was high during the last three complete April to September seasons. Such a zone is marked “≈” and carries a lower confidence.",
        "If the weather service is switched off, the site shows “No zone, no weather service” and a neutral placeholder. Treat its zone and EAL as missing, not as low.",
      ],
      de: [
        "Der Hagel-Score (0 bis 100) stammt in dieser Reihenfolge aus: einem lizenzierten Anbieter, den du anbindest, der Hagelzone der Postleitzahl oder einer Schätzung aus Wetterdaten.",
        "Die PLZ-Zonen sind das eigene Zonierungsmodell der App: sechs Klassen von 1 (sehr gering) bis 6 (sehr hoch) für 8.183 deutsche Postleitzahlen, Stand 2024. Es ist keine GDV-Zone und keine Tarifzone eines Versicherers und beschreibt die regionale Gefährdung, nicht den einzelnen Standort. Wie die Zonen hergeleitet wurden, ist im Projekt nicht dokumentiert. Die Zonen 1 bis 6 entsprechen den Scores 0, 20, 40, 60, 80 und 100.",
        "Ein Standort ohne PLZ-Zone, etwa im Ausland, bekommt eine aus Wetterdaten von Open-Meteo geschätzte Zone: wie oft die konvektive Energie (CAPE) in den letzten drei vollständigen Saisons von April bis September hoch war. Eine solche Zone ist mit „≈“ markiert und hat eine geringere Konfidenz.",
        "Ist der Wetterdienst ausgeschaltet, zeigt der Standort „Keine Zone, kein Wetterdienst“ und einen neutralen Platzhalter. Behandle Zone und EAL dann als fehlend, nicht als niedrig.",
      ],
      fr: [
        "Le score grêle (0 à 100) provient, dans cet ordre, d’un fournisseur sous licence que vous connectez, de la zone de grêle du code postal ou d’une estimation fondée sur des données météo.",
        "Les zones par code postal sont le modèle de zonage propre à l’application : six classes de 1 (très faible) à 6 (très élevée) pour 8 183 codes postaux allemands, état 2024. Ce n’est ni une zone GDV ni la zone tarifaire d’un assureur, et il décrit l’aléa régional, pas le site lui-même. Le projet ne documente pas la manière dont les zones ont été établies. Les zones 1 à 6 correspondent aux scores 0, 20, 40, 60, 80 et 100.",
        "Un site sans zone par code postal, par exemple hors d’Allemagne, reçoit une zone estimée à partir des données météo d’Open-Meteo : la fréquence à laquelle l’énergie convective (CAPE) a été élevée pendant les trois dernières saisons complètes d’avril à septembre. Une telle zone est marquée « ≈ » et porte une confiance plus faible.",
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
    "The site detail prints the calculation, for example “65 vehicles × 0.00441 damages per vehicle and year × €4,709 = €1,349”. Without a vehicle count there is no EAL: the app shows “no vehicle count”, not €0. Neither the sum insured nor an estimate from the lot area stands in for the count.",
    "The defaults come from a postcode loss table at 2025 prices with 8,321 postcodes; its data source is not documented. Sites without a postcode value use the mean of their zone: 0.0014, 0.0021, 0.0046, 0.0057, 0.0077 and 0.0116 for the zones 1 to 6. About 50 % of the damages are small (€2,119 per vehicle), 40 % medium (€5,621) and 10 % large (€13,991), which gives €4,709 per damaged vehicle. A λ you change applies to the whole zone, in place of the postcode values. The value per vehicle is €25,000. You edit all of them under Parameters → Hail EAL, and a change rescores every site.",
  ],
  de: [
    "Der erwartete Jahresschaden (EAL) je Standort ist:",
    "N ist die Zahl der Fahrzeuge auf dem Gelände: deine eigene Zählung, wo du eine gesetzt hast, sonst die der Erkennung. λ ist die Zahl der Hagelschäden je Fahrzeug und Jahr: der Wert der Postleitzahl oder, wo die Tabelle keinen hat, der Hagelzone. p und S sind Anteil und Schaden je Fahrzeug bei kleinen, mittleren und großen Schäden. Ein Schaden je Fahrzeug übersteigt nie den Wert je Fahrzeug.",
    "Das Standortdetail druckt die Rechnung aus, etwa „65 Fahrzeuge × 0,00441 Schäden je Fahrzeug und Jahr × 4.709 € = 1.349 €“. Ohne Fahrzeugzahl gibt es keine EAL: Die App zeigt „keine Fahrzeugzahl“, nicht 0 €. Weder die Versicherungssumme noch eine Schätzung aus der Grundstücksfläche ersetzt die Zählung.",
    "Die Vorgaben stammen aus einer PLZ-Schadentabelle zu Preisen von 2025 mit 8.321 Postleitzahlen; ihre Datenquelle ist nicht dokumentiert. Standorte ohne PLZ-Wert nutzen den Mittelwert ihrer Zone: 0,0014, 0,0021, 0,0046, 0,0057, 0,0077 und 0,0116 für die Zonen 1 bis 6. Rund 50 % der Schäden sind klein (2.119 € je Fahrzeug), 40 % mittel (5.621 €) und 10 % groß (13.991 €); das ergibt 4.709 € je beschädigtem Fahrzeug. Ein geändertes λ gilt für die ganze Zone, anstelle der PLZ-Werte. Der Wert je Fahrzeug beträgt 25.000 €. Alles lässt sich unter Parameter → Hagel-EAL ändern, und eine Änderung bewertet jeden Standort neu.",
  ],
  fr: [
    "La perte annuelle attendue (EAL) par site est :",
    "N est le nombre de véhicules sur le terrain : votre propre comptage si vous en avez fixé un, sinon celui du détecteur. λ est le nombre de dommages de grêle par véhicule et par an : la valeur du code postal du site ou, si le tableau n’en contient pas, celle de sa zone de grêle. p et S sont la part et le dommage par véhicule des dommages faibles, moyens et forts. Un dommage par véhicule ne dépasse jamais la valeur par véhicule.",
    "Le détail du site affiche le calcul, par exemple « 65 véhicules × 0,00441 dommages par véhicule et par an × 4 709 € = 1 349 € ». Sans nombre de véhicules, il n’y a pas d’EAL : l’application affiche « aucun nombre de véhicules », et non 0 €. Ni la somme assurée ni une estimation à partir de la surface du terrain ne remplacent le comptage.",
    "Les valeurs par défaut proviennent d’un tableau de sinistres par code postal aux prix de 2025, avec 8 321 codes postaux ; sa source de données n’est pas documentée. Les sites sans valeur pour leur code postal utilisent la moyenne de leur zone : 0,0014, 0,0021, 0,0046, 0,0057, 0,0077 et 0,0116 pour les zones 1 à 6. Environ 50 % des dommages sont faibles (2 119 € par véhicule), 40 % moyens (5 621 €) et 10 % forts (13 991 €), soit 4 709 € par véhicule endommagé. Un λ modifié vaut pour toute la zone, à la place des valeurs par code postal. La valeur par véhicule est de 25 000 €. Tout se modifie sous Paramètres → EAL grêle, et une modification réévalue chaque site.",
  ],
};

const DETAILS: Section[] = [
  {
    id: "calibration",
    title: { en: "Calibration status", de: "Kalibrierungsstatus", fr: "Statut de calibrage" },
    body: {
      en: [
        "The defaults are not confirmed as calibrated, because the data source of the loss table is not documented. The parameters page therefore carries a calibration status: “Default values”, “Own values” once you changed a value, or “Calibrated”, with source and date, when the values were set against loss experience.",
        "The status appears in the site detail, on the dashboard, in every export and in the site report. As long as the values are not calibrated, the confidence of the EAL is capped at 60 %. Every change of the parameters is logged with the old and the new value.",
      ],
      de: [
        "Die Vorgaben sind nicht als kalibriert bestätigt, weil die Datenquelle der Schadentabelle nicht dokumentiert ist. Die Parameterseite führt deshalb einen Kalibrierungsstatus: „Standardwerte“, „Eigene Werte“, sobald du einen Wert geändert hast, oder „Kalibriert“ mit Quelle und Datum, wenn die Werte an Schadenerfahrung ausgerichtet wurden.",
        "Der Status erscheint im Standortdetail, im Dashboard, in jedem Export und im Standortbericht. Solange die Werte nicht kalibriert sind, ist die Konfidenz der EAL auf 60 % begrenzt. Jede Parameteränderung wird mit altem und neuem Wert protokolliert.",
      ],
      fr: [
        "Les valeurs par défaut ne sont pas confirmées comme calibrées, car la source de données du tableau n’est pas documentée. La page des paramètres porte donc un statut de calibrage : « Valeurs par défaut », « Valeurs propres » dès que vous avez modifié une valeur, ou « Calibré », avec source et date, lorsque les valeurs ont été ajustées sur la sinistralité.",
        "Le statut apparaît dans le détail du site, dans le tableau de bord, dans chaque export et dans le rapport de site. Tant que les valeurs ne sont pas calibrées, la confiance de l’EAL est plafonnée à 60 %. Chaque modification des paramètres est consignée avec l’ancienne et la nouvelle valeur.",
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
        "The net figure is an approximation, because the model knows three damage sizes and not a distribution of losses, and assumes that a hail event hits every vehicle on the lot. A deductible per vehicle, an annual aggregate limit or a limit across the portfolio is not modelled. It is not a pricing, reinsurance or claims calculation.",
      ],
      de: [
        "Die EAL ist brutto. Hat ein Standort einen Selbstbehalt oder eine Höchstentschädigung, zeigt die App auch einen Nettowert: je Schadenereignis der Schaden abzüglich Selbstbehalt, höchstens die Höchstentschädigung, gerechnet für jede der drei Ereignisgrößen. Ohne beide Angaben ist netto gleich brutto.",
        "Beispiel: 100 Fahrzeuge bei λ = 0,0077 mit einem Selbstbehalt von 50.000 € und einer Höchstentschädigung von 500.000 € ergeben eine Brutto-EAL von 3.626 € und eine Netto-EAL von rund 2.548 €.",
        "Der Nettowert ist eine Näherung, weil das Modell drei Schadengrößen kennt und keine Schadenverteilung und annimmt, dass ein Hagelereignis alle Fahrzeuge auf dem Gelände trifft. Ein Selbstbehalt je Fahrzeug, ein Jahreslimit oder ein portfolioweites Limit wird nicht abgebildet. Er ist keine Preis-, Rückversicherungs- oder Schadenberechnung.",
      ],
      fr: [
        "L’EAL est brute. Lorsqu’un site a une franchise ou une indemnité maximale, l’application affiche aussi un chiffre net : pour chaque sinistre, le dommage moins la franchise, au plus l’indemnité maximale, calculé pour chacune des trois tailles d’épisode. Sans ces deux données, le net est égal au brut.",
        "Exemple : 100 véhicules avec λ = 0,0077, une franchise de 50 000 € et une indemnité maximale de 500 000 € donnent une EAL brute de 3 626 € et une EAL nette d’environ 2 548 €.",
        "Le chiffre net est une approximation, car le modèle connaît trois tailles de dommage et non une distribution des sinistres, et suppose qu’un épisode de grêle touche tous les véhicules du site. Une franchise par véhicule, une limite annuelle ou une limite à l’échelle du portefeuille n’est pas modélisée. Ce n’est pas un calcul de tarification, de réassurance ni de sinistre.",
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
        "Der Wert selbst, die Exposure und alle Portfoliosummen behalten die aktuelle Zählung.",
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
      vehicles moved before a storm are not modelled. For sources and limitations see {link}.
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
        <p className="mt-4">{lead}</p>
        <div className="mt-4">
          <CodeBlock code={EAL_FORMULA} plain />
        </div>
        <p className="text-muted-foreground mt-4">{symbols}</p>
        <p className="text-muted-foreground mt-4">{example}</p>
        <p className="text-muted-foreground mt-4">{defaults}</p>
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
        "One storm can hit several sites. The app therefore groups sites that lie close together into accumulations: two sites belong together when they are at most 10 km apart (the radius is a parameter). Neighbours chain, so an accumulation can be much larger than the radius. Existing business, new business and sites without a business type all count.",
        "For each accumulation the dashboard shows the exposure and a “Loss scenario 15 %”: the exposure times a fixed damage rate that you can change. It is a what-if figure, not a PML from a catastrophe model.",
      ],
      de: [
        "Ein Unwetter kann mehrere Standorte treffen. Die App fasst deshalb nah beieinander liegende Standorte zu Kumulationen zusammen: Zwei Standorte gehören zusammen, wenn sie höchstens 10 km auseinander liegen (der Radius ist ein Parameter). Nachbarn verketten sich, eine Kumulation kann also deutlich größer sein als der Radius. Bestandsgeschäft, Neugeschäft und Standorte ohne Geschäftsart zählen alle mit.",
        "Je Kumulation zeigt das Dashboard die Exposure und ein „Schadenszenario 15 %“: die Exposure mal einen festen Schadensatz, den du ändern kannst. Das ist eine Was-wäre-wenn-Zahl, kein PML aus einem Katastrophenmodell.",
      ],
      fr: [
        "Un même orage peut toucher plusieurs sites. L’application regroupe donc les sites proches en cumuls : deux sites vont ensemble s’ils sont distants d’au plus 10 km (le rayon est un paramètre). Les voisins s’enchaînent, un cumul peut donc être bien plus étendu que le rayon. Les affaires existantes, les affaires nouvelles et les sites sans type d’activité comptent tous.",
        "Pour chaque cumul, le tableau de bord montre l’exposition et un « Scénario de sinistre 15 % » : l’exposition multipliée par un taux de dommage fixe que vous pouvez modifier. C’est un chiffre hypothétique, pas un PML issu d’un modèle catastrophe.",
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
        "You can set a capacity per accumulation (the reinsurance threshold, €50 million by default) and per hail zone (none by default). The dashboard then shows how much is used, what is left or exceeded and which part is new business: free below 50 %, partly used from 50 %, exhausted from 100 %.",
        "A capacity is an organisational limit you set. It changes no score and no EAL, and it is a limit on exposure, not on loss: deductibles, maximum indemnities and existing reinsurance are not deducted.",
      ],
      de: [
        "Du kannst eine Kapazität je Kumulation (die Rückversicherungsschwelle, ab Werk 50 Mio. €) und je Hagelzone (ab Werk keine) festlegen. Das Dashboard zeigt dann, wie viel belegt ist, was übrig oder überschritten ist und welcher Teil Neugeschäft ist: frei unter 50 %, teilweise belegt ab 50 %, ausgeschöpft ab 100 %.",
        "Eine Kapazität ist eine organisatorische Grenze, die du festlegst. Sie ändert keinen Score und keine EAL und begrenzt die Exposure, nicht den Schaden: Selbstbehalte, Höchstentschädigungen und bestehende Rückversicherung werden nicht abgezogen.",
      ],
      fr: [
        "Vous pouvez fixer une capacité par cumul (le seuil de réassurance, 50 millions d’euros par défaut) et par zone de grêle (aucune par défaut). Le tableau de bord montre alors la part utilisée, ce qui reste ou est dépassé et la part d’affaires nouvelles : libre sous 50 %, partiellement utilisée à partir de 50 %, épuisée à partir de 100 %.",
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
        "The notices on the dashboard follow fixed rules: a hail zone of 5 or 6, a site that carries 20 % or more of the portfolio’s EAL, an accumulation above its threshold, a maximum indemnity that is reached or nearly reached (from 70 %), and data that needs checking, such as an estimated zone.",
        "They are screening hints, not an underwriting or pricing decision. A notice is a request to look, not a decline.",
      ],
      de: [
        "Die Hinweise im Dashboard folgen festen Regeln: eine Hagelzone 5 oder 6, ein Standort mit 20 % oder mehr der Portfolio-EAL, eine Kumulation über ihrer Schwelle, eine erreichte oder fast erreichte Höchstentschädigung (ab 70 %) und Daten, die zu prüfen sind, etwa eine geschätzte Zone.",
        "Es sind Screening-Hinweise, keine Zeichnungs- oder Preisentscheidung. Ein Hinweis ist eine Bitte hinzusehen, keine Ablehnung.",
      ],
      fr: [
        "Les notes du tableau de bord suivent des règles fixes : une zone de grêle 5 ou 6, un site portant 20 % ou plus de l’EAL du portefeuille, un cumul au-dessus de son seuil, une indemnité maximale atteinte ou presque atteinte (à partir de 70 %), et des données à vérifier, comme une zone estimée.",
        "Ce sont des indications de présélection, pas une décision de souscription ni de tarification. Une note est une invitation à regarder, pas un refus.",
      ],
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
      ],
      de: [
        "„Hagel-Szenarien“ im Ebenen-Panel spielt ein Unwetter über dem Portfolio ab und rechnet zusammen, was es kosten würde. Ein Unwetter kann von der App erzeugt, auf der Karte von einem Startpunkt aus oder entlang einer Linie gezeichnet werden oder aus echten Daten stammen.",
        "Für ein erzeugtes Unwetter stellst du die Stärke ein („Mäßig“: Hagel in einem bis zu 6 km breiten Streifen, „Schwer“: großer Hagel, 10 km, „Extrem“: großer Hagel, 16 km), die Zugrichtung, die Geschwindigkeit (20 bis 90 km/h) und die Dauer (30 bis 240 Minuten). Ein Unwettertag enthält ein bis zwölf Unwetter. Eine geänderte Einstellung ändert sofort dasselbe Unwetter; „Neu würfeln“ zieht ein neues.",
        "Ein Standort gilt als getroffen, wenn das Unwetter innerhalb seiner Reichweite vorbeizieht (ab Werk 1 km). Der Schaden ist die Exposure des Standorts mal den Schadensatz der Hagelklasse: ab Werk 30 % bei großem Hagel, 15 % bei Hagel und 5 % bei einem Gemisch aus Regen und Hagel. Die Ereigniskarte spielt das Unwetter ab, markiert, wann welcher Standort getroffen wird, und listet die Standorte nach Zeit oder Schaden.",
      ],
      fr: [
        "« Scénarios de grêle » dans le panneau des calques fait passer un orage sur le portefeuille et additionne ce qu’il coûterait. Un orage peut être généré par l’application, dessiné sur la carte à partir d’un point de départ ou le long d’une ligne, ou provenir de données réelles.",
        "Pour un orage généré, vous réglez l’intensité (« Modérée » : grêle sur une bande jusqu’à 6 km de large, « Forte » : grosse grêle, 10 km, « Extrême » : grosse grêle, 16 km), la direction, la vitesse (20 à 90 km/h) et la durée (30 à 240 minutes). Une journée d’orages compte de un à douze orages. Modifier un réglage modifie aussitôt le même orage ; « Relancer » en tire un nouveau.",
        "Un site est considéré comme touché lorsque l’orage passe dans sa portée (1 km par défaut). La perte est l’exposition du site multipliée par le taux de dommage de la classe de grêle : par défaut 30 % pour la grosse grêle, 15 % pour la grêle et 5 % pour un mélange de pluie et de grêle. La fiche d’événement rejoue l’orage, marque le moment où chaque site est touché et liste les sites par heure ou par perte.",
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
    body: {
      en: [
        "Searches for the straight track that costs the portfolio most at the strength, speed and duration you set. It tries tracks through each of the 60 sites with the largest exposure in twelve directions, and tracks through pairs of them.",
        "It is a search, not a proven maximum and not a PML: curved tracks, other directions and tracks that pass between other sites are not examined. The event card says how many tracks were compared.",
      ],
      de: [
        "Sucht die gerade Zugbahn, die das Portfolio bei der eingestellten Stärke, Geschwindigkeit und Dauer am meisten kostet. Geprüft werden Zugbahnen durch jeden der 60 Standorte mit der größten Exposure in zwölf Richtungen sowie Zugbahnen durch Paare von ihnen.",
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
        "Schadenszenario, Kapazität und Hinweise sind Screening-Zahlen zur Exposure, keine Schadenschätzung aus einem Katastrophenmodell und keine technische, rechtliche oder versicherungstechnische Entscheidung.",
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
