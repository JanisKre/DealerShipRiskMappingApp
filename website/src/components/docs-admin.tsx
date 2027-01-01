import { A } from "@/components/docs-blocks";
import { type Section, Sections } from "@/components/docs-guide";
import type { Lang, Localized } from "@/lib/i18n";
import { repoFile } from "@/lib/site";

/**
 * AI features, privacy and the page for IT. Facts follow docs/ai-features.md,
 * docs/agent-protocols.md, PRIVACY.md, docs/admin-guide.md and
 * desktop-app/src/shared/policy.ts (the policy keys listed here must match
 * that schema).
 */

const AI: Section[] = [
  {
    id: "optional",
    title: {
      en: "Optional, and never the source of a figure",
      de: "Optional und nie die Quelle einer Zahl",
      fr: "Facultatif, et jamais la source d’un chiffre",
    },
    body: {
      en: [
        "The app works completely without AI. Every AI feature sits on top of a fixed function of the app: counts, zones, amounts and the EAL always come from the app, and the model only words, sorts or suggests. Without a provider the AI buttons are hidden and nothing is sent.",
        "Your underwriting notes are never sent to an AI, whichever feature you use.",
      ],
      de: [
        "Die App funktioniert vollständig ohne KI. Jede KI-Funktion sitzt auf einer festen Funktion der App: Zählungen, Zonen, Beträge und die EAL kommen immer aus der App, das Modell formuliert, sortiert oder schlägt nur vor. Ohne Anbieter sind die KI-Schaltflächen ausgeblendet, und es wird nichts gesendet.",
        "Deine Underwriting-Notizen gehen nie an eine KI, egal welche Funktion du nutzt.",
      ],
      fr: [
        "L’application fonctionne entièrement sans IA. Chaque fonction IA repose sur une fonction fixe de l’application : comptages, zones, montants et EAL viennent toujours de l’application, le modèle ne fait que formuler, trier ou proposer. Sans fournisseur, les boutons IA sont masqués et rien n’est envoyé.",
        "Vos notes de souscription ne sont jamais envoyées à une IA, quelle que soit la fonction utilisée.",
      ],
    },
  },
  {
    id: "providers",
    title: { en: "Providers", de: "Anbieter", fr: "Fournisseurs" },
    body: {
      en: [
        "Under Settings → AI (optional) → “AI assistant” you choose OpenAI, Anthropic Claude, Google Gemini, a local model (Ollama, LM Studio or llama.cpp on this computer) or your own server that speaks the OpenAI interface.",
        "“Test connection” checks what the model can do: how much text it takes, whether it reads images and whether it answers in a structured form. Features a small local model cannot do are hidden instead of failing.",
      ],
      de: [
        "Unter Einstellungen → KI (optional) → „KI-Assistent“ wählst du OpenAI, Anthropic Claude, Google Gemini, ein lokales Modell (Ollama, LM Studio oder llama.cpp auf diesem Computer) oder einen eigenen Server mit OpenAI-Schnittstelle.",
        "„Verbindung testen“ prüft, was das Modell kann: wie viel Text es aufnimmt, ob es Bilder liest und ob es strukturiert antwortet. Funktionen, die ein kleines lokales Modell nicht beherrscht, werden ausgeblendet, statt zu scheitern.",
      ],
      fr: [
        "Dans Réglages → IA (facultatif) → « Assistant IA », vous choisissez OpenAI, Anthropic Claude, Google Gemini, un modèle local (Ollama, LM Studio ou llama.cpp sur cet ordinateur) ou votre propre serveur compatible avec l’interface d’OpenAI.",
        "« Tester la connexion » vérifie ce que sait faire le modèle : la quantité de texte acceptée, la lecture d’images et les réponses structurées. Les fonctions qu’un petit modèle local ne maîtrise pas sont masquées au lieu d’échouer.",
      ],
    },
    more: {
      page: "settings",
      label: { en: "Settings explained", de: "Einstellungen erklärt", fr: "Réglages expliqués" },
    },
  },
  {
    id: "features",
    title: {
      en: "What each feature does and sends",
      de: "Was jede Funktion tut und sendet",
      fr: "Ce que fait et envoie chaque fonction",
    },
    body: {
      en: ["Each feature sends only what it needs:"],
      de: ["Jede Funktion sendet nur, was sie braucht:"],
      fr: ["Chaque fonction n’envoie que ce dont elle a besoin :"],
    },
    list: {
      en: [
        "Memo with checked figures: a memo for one site. Every number is checked against the app’s facts, and a sentence with any other number is removed. Sent: the site’s name, its numbered facts and weak points.",
        "Chat: questions about the portfolio. Sent: portfolio figures and site details such as name, postcode and town, group and sales partner. No street address.",
        "Portfolio questions: a question such as “how many sites in zone 5 belong to group X” becomes a filter that the app runs over every site and shows with “x of y sites”. Sent: the question and the lists of sales partners, sub-portfolios, groups and towns. No amounts.",
        "Site questions on the aerial image: hail nets, canopies, parking deck and others, answered on the image. Sent: the aerial image with the boundary drawn on it, without name or address. With a local model nothing leaves the computer.",
        "Help at import: a suggestion which column is which (sent: column names and the kind of content, never a cell value) and a suggested correction for an address that was not found (sent: the address text only, to a cloud provider only after you tick it for this import).",
        "Dealership replies: sorts a pasted reply to your questions; only answers quoted literally from the reply are shown. Sent: the questions and the reply.",
        "Scenario from one sentence: reads place, width and strength from a description, and the app builds the draft. Sent: the sentence.",
        "Commentary in the site report: printed only when you add it, marked as AI-generated.",
        "Smaller helpers: “AI order” for the review queue (sent: a neutral ID, reasons, data basis, zone and EAL rank; no names or amounts), explanations of changes and of a comparison (sent: names, dates, vehicles, zones and EAL) and drafted messages to dealers (sent: names and the questions, or the hail event).",
      ],
      de: [
        "Memo mit Zahlenprüfung: ein Memo zu einem Standort. Jede Zahl wird gegen die Fakten der App geprüft, und ein Satz mit einer anderen Zahl wird entfernt. Gesendet: Name des Standorts, seine nummerierten Fakten und Schwachstellen.",
        "Chat: Fragen zum Portfolio. Gesendet: Portfoliozahlen und Standortdetails wie Name, Postleitzahl und Ort, Gruppe und Vertriebspartner. Keine Straßenadresse.",
        "Portfolio-Fragen: Eine Frage wie „Wie viele Standorte in Zone 5 gehören zur Gruppe X?“ wird zu einem Filter, den die App über alle Standorte rechnet und mit „x von y Standorten“ zeigt. Gesendet: die Frage und die Listen der Vertriebspartner, Teilportfolios, Gruppen und Orte. Keine Beträge.",
        "Standort-Fragen am Luftbild: Hagelnetze, Überdachungen, Parkdeck und weitere, am Bild beantwortet. Gesendet: das Luftbild mit eingezeichneter Grenze, ohne Name und Adresse. Mit einem lokalen Modell verlässt nichts den Computer.",
        "Hilfe beim Import: ein Vorschlag, welche Spalte was ist (gesendet: Spaltennamen und Art des Inhalts, nie ein Zellwert), und ein Korrekturvorschlag für eine nicht gefundene Adresse (gesendet: nur der Adresstext, an einen Cloud-Anbieter erst nach deinem Häkchen für diesen Import).",
        "Antworten des Autohauses: ordnet eine eingefügte Antwort deinen Fragen zu; gezeigt werden nur Antworten, die wörtlich in der Antwort stehen. Gesendet: die Fragen und die Antwort.",
        "Szenario aus einem Satz: liest Ort, Breite und Stärke aus einer Beschreibung, den Entwurf baut die App. Gesendet: der Satz.",
        "Kommentar im Standortbericht: wird nur gedruckt, wenn du ihn übernimmst, gekennzeichnet als KI-erzeugt.",
        "Kleinere Hilfen: „KI-Reihenfolge“ für die Prüfliste (gesendet: eine neutrale ID, Gründe, Datenbasis, Zone und EAL-Rang; keine Namen oder Beträge), Erklärungen zu Änderungen und zu einem Vergleich (gesendet: Namen, Daten, Fahrzeuge, Zonen und EAL) und Entwürfe für Nachrichten an Autohäuser (gesendet: Namen und die Fragen oder das Hagelereignis).",
      ],
      fr: [
        "Note aux chiffres vérifiés : une note pour un site. Chaque nombre est vérifié par rapport aux faits de l’application, et une phrase contenant un autre nombre est supprimée. Envoyé : le nom du site, ses faits numérotés et ses points faibles.",
        "Chat : questions sur le portefeuille. Envoyé : chiffres du portefeuille et détails des sites tels que nom, code postal et ville, groupe et partenaire commercial. Pas d’adresse postale.",
        "Questions sur le portefeuille : une question comme « combien de sites en zone 5 appartiennent au groupe X » devient un filtre que l’application applique à tous les sites et affiche avec « x sites sur y ». Envoyé : la question et les listes de partenaires commerciaux, sous-portefeuilles, groupes et villes. Aucun montant.",
        "Questions sur le site à partir de l’image aérienne : filets anti-grêle, auvents, parking à étages et autres, auxquelles l’image répond. Envoyé : l’image aérienne avec la limite tracée, sans nom ni adresse. Avec un modèle local, rien ne quitte l’ordinateur.",
        "Aide à l’import : une suggestion d’attribution des colonnes (envoyé : noms de colonnes et type de contenu, jamais une valeur de cellule) et une correction proposée pour une adresse introuvable (envoyé : uniquement le texte de l’adresse, à un fournisseur cloud seulement après avoir coché la case pour cet import).",
        "Réponses de la concession : classe une réponse collée selon vos questions ; seules les réponses citées mot pour mot sont affichées. Envoyé : les questions et la réponse.",
        "Scénario à partir d’une phrase : lit lieu, largeur et intensité dans une description, l’application construit le brouillon. Envoyé : la phrase.",
        "Commentaire dans le rapport de site : imprimé seulement si vous l’ajoutez, signalé comme généré par IA.",
        "Petites aides : « Ordre IA » pour la file de vérification (envoyé : un ID neutre, motifs, qualité des données, zone et rang d’EAL ; ni noms ni montants), explications des changements et d’une comparaison (envoyé : noms, dates, véhicules, zones et EAL) et brouillons de messages aux concessions (envoyé : noms et questions, ou l’événement de grêle).",
      ],
    },
  },
  {
    id: "dashboards",
    title: { en: "AI dashboards", de: "KI-Dashboards", fr: "Tableaux de bord IA" },
    body: {
      en: [
        "Ask the chat for a dashboard (“Build a dashboard of all locations from zone 4”) and it is built from a fixed set of tiles (KPIs, bar and pie charts, tables) and saved as a tab next to the overview; follow-up requests change it. Its parts can be rearranged by dragging.",
        "The figures are computed by the app from your portfolio, not by the model. The model sees your request, the available tiles, the number of sites and the lists of sales partners, sub-portfolios, groups and towns, but no values of single sites.",
      ],
      de: [
        "Bitte den Chat um ein Dashboard („Baue mir ein Dashboard zu allen Standorten ab Zone 4“): Es entsteht aus festen Bausteinen (Kennzahlen, Balken- und Kreisdiagramme, Tabellen) und wird als Tab neben der Übersicht gespeichert; weitere Wünsche ändern es. Seine Bausteine lassen sich per Drag-and-drop umsortieren.",
        "Die Zahlen berechnet die App aus deinem Portfolio, nicht das Modell. Das Modell sieht deinen Wunsch, die verfügbaren Bausteine, die Zahl der Standorte und die Listen der Vertriebspartner, Teilportfolios, Gruppen und Orte, aber keine Werte einzelner Standorte.",
      ],
      fr: [
        "Demandez un tableau de bord au chat (« Crée un tableau de bord de tous les sites à partir de la zone 4 ») : il est construit à partir de blocs fixes (indicateurs, diagrammes en barres et circulaires, tableaux) et enregistré comme onglet à côté de la vue d’ensemble ; les demandes suivantes le modifient. Ses blocs se réorganisent par glisser-déposer.",
        "Les chiffres sont calculés par l’application à partir de votre portefeuille, pas par le modèle. Le modèle voit votre demande, les blocs disponibles, le nombre de sites et les listes de partenaires commerciaux, sous-portefeuilles, groupes et villes, mais aucune valeur de site.",
      ],
    },
  },
  {
    id: "control",
    title: {
      en: "Keeping track and keeping control",
      de: "Überblick und Kontrolle",
      fr: "Garder la trace et le contrôle",
    },
    body: {
      en: [
        "The AI record book lists every request with its feature, model, server, duration, token use, the text sent and the answer; images are counted, not stored. It stays on this computer and can be exported. It keeps the newest 5,000 entries unless you change that in the settings.",
        "Your IT can switch AI off for the computer, restrict it to models on this computer or to listed servers. The app then says that the request is not allowed here instead of sending it.",
      ],
      de: [
        "Das KI-Protokollbuch führt jede Anfrage mit Funktion, Modell, Server, Dauer, Tokenverbrauch, gesendetem Text und Antwort; Bilder werden gezählt, nicht gespeichert. Es bleibt auf diesem Computer und lässt sich exportieren. Es behält die neuesten 5.000 Einträge, solange du das nicht in den Einstellungen änderst.",
        "Eure IT kann KI für den Computer abschalten oder auf Modelle auf diesem Computer oder auf gelistete Server beschränken. Die App sagt dann, dass die Anfrage hier nicht erlaubt ist, statt sie zu senden.",
      ],
      fr: [
        "Le journal de l’IA liste chaque requête avec sa fonction, le modèle, le serveur, la durée, la consommation de jetons, le texte envoyé et la réponse ; les images sont comptées, pas enregistrées. Il reste sur cet ordinateur et peut être exporté. Il garde les 5 000 entrées les plus récentes, sauf si vous changez cela dans les réglages.",
        "Votre service informatique peut désactiver l’IA sur l’ordinateur ou la limiter aux modèles de cet ordinateur ou à des serveurs listés. L’application indique alors que la requête n’est pas autorisée ici au lieu de l’envoyer.",
      ],
    },
    more: {
      page: "it-admin",
      label: {
        en: "IT rollout and policy",
        de: "IT-Verteilung und Richtlinie",
        fr: "Déploiement et politique informatique",
      },
    },
  },
  {
    id: "api-keys",
    title: { en: "API keys", de: "API-Keys", fr: "Clés API" },
    body: {
      en: [
        "API keys are encrypted with the operating system’s keychain and never stored in plain text. A key is bound to the server it was saved for, and “Remove key” in the settings deletes it.",
      ],
      de: [
        "API-Keys werden mit dem Schlüsselbund des Betriebssystems verschlüsselt und nie im Klartext gespeichert. Ein Schlüssel ist an den Server gebunden, für den er gespeichert wurde, und „Schlüssel entfernen“ in den Einstellungen löscht ihn.",
      ],
      fr: [
        "Les clés API sont chiffrées avec le trousseau du système d’exploitation et ne sont jamais stockées en clair. Une clé est liée au serveur pour lequel elle a été enregistrée, et « Supprimer la clé » dans les réglages l’efface.",
      ],
    },
  },
];

export const AI_PAGE: Localized<React.ReactNode> = {
  en: <Sections sections={AI} lang="en" />,
  de: <Sections sections={AI} lang="de" />,
  fr: <Sections sections={AI} lang="fr" />,
};

const PRIVACY: Section[] = [
  {
    id: "local-data",
    title: {
      en: "What stays on your computer",
      de: "Was auf deinem Computer bleibt",
      fr: "Ce qui reste sur votre ordinateur",
    },
    body: {
      en: [
        "There are no accounts, no analytics and no telemetry; the maintainer receives none of your data. Portfolios, results, settings, chats and the AI record book live in a local database, and downloaded map and image data in a separate cache.",
        "The app does not encrypt the database; only access keys are encrypted. Keep full-disk encryption (FileVault, BitLocker) switched on. The log file can name sites you analyzed.",
        "Settings → Data sources → “Backup” creates and restores a backup. Settings → General → “App & support” exports a diagnostics file (settings without keys, record counts and the recent log) and deletes all local data.",
      ],
      de: [
        "Es gibt keine Konten, keine Analyse-Tools und keine Telemetrie; der Maintainer erhält keine deiner Daten. Portfolios, Ergebnisse, Einstellungen, Chats und das KI-Protokollbuch liegen in einer lokalen Datenbank, geladene Karten- und Bilddaten in einem getrennten Cache.",
        "Die App verschlüsselt die Datenbank nicht; nur Zugangsschlüssel sind verschlüsselt. Lass die Festplattenverschlüsselung (FileVault, BitLocker) eingeschaltet. Die Protokolldatei kann Standorte nennen, die du analysiert hast.",
        "Einstellungen → Datenquellen → „Datensicherung“ erstellt ein Backup und stellt es wieder her. Einstellungen → Allgemein → „App & Support“ exportiert eine Diagnosedatei (Einstellungen ohne Schlüssel, Datensatzzahlen und das jüngste Protokoll) und löscht alle lokalen Daten.",
      ],
      fr: [
        "Pas de compte, pas d’outil d’analyse d’audience, pas de télémétrie ; le mainteneur ne reçoit aucune de vos données. Portefeuilles, résultats, réglages, chats et journal de l’IA se trouvent dans une base locale, les données de cartes et d’images téléchargées dans un cache séparé.",
        "L’application ne chiffre pas la base ; seules les clés d’accès sont chiffrées. Gardez le chiffrement du disque (FileVault, BitLocker) activé. Le fichier journal peut nommer des sites que vous avez analysés.",
        "Réglages → Sources de données → « Sauvegarde » crée et restaure une sauvegarde. Réglages → Général → « Application et support » exporte un fichier de diagnostic (réglages sans clés, nombres d’enregistrements et journal récent) et supprime toutes les données locales.",
      ],
    },
  },
  {
    id: "external-services",
    title: { en: "External services", de: "Externe Dienste", fr: "Services externes" },
    body: {
      en: [
        "To analyze a site, the app asks public services. Most requests contain an address or coordinates:",
      ],
      de: [
        "Um einen Standort zu analysieren, fragt die App öffentliche Dienste. Die meisten Anfragen enthalten eine Adresse oder Koordinaten:",
      ],
      fr: [
        "Pour analyser un site, l’application interroge des services publics. La plupart des requêtes contiennent une adresse ou des coordonnées :",
      ],
    },
    list: {
      en: [
        "Finding the address: Nominatim, Photon and the states’ address services receive the address or the search text, Nominatim also the dealership’s name when the address alone is not found.",
        "Boundaries and buildings: Overpass (OpenStreetMap), the states’ cadastre services and the official building map receive the area around the site.",
        "Aerial images: Esri World Imagery with its archive of earlier versions and the states’ image services receive the image tiles around the site. In some states a height-data service is asked as well.",
        "Background maps: Esri, OpenStreetMap, OpenTopoMap and basemap.de receive the part of the map you look at.",
        "Weather: Open-Meteo receives the coordinates of sites without a postcode hail zone. It can be switched off.",
        "Hail observations: the open data of the Deutscher Wetterdienst is downloaded without sending any site.",
        "Dealer directory (Overture Maps), updates (GitHub) and the detection model (Hugging Face, otherwise GitHub): downloads without portfolio data.",
        "A licensed hail provider, an AI provider or a data source of your own is contacted only once you configure it.",
      ],
      de: [
        "Adresse finden: Nominatim, Photon und die Adressdienste der Länder erhalten die Adresse oder den Suchtext, Nominatim auch den Namen des Autohauses, wenn die Adresse allein nicht gefunden wird.",
        "Grenzen und Gebäude: Overpass (OpenStreetMap), die Katasterdienste der Länder und die amtliche Gebäudekarte erhalten das Gebiet um den Standort.",
        "Luftbilder: Esri World Imagery mit seinem Archiv früherer Fassungen und die Bilddienste der Länder erhalten die Bildkacheln um den Standort. In einigen Ländern wird zusätzlich ein Höhendatendienst abgefragt.",
        "Hintergrundkarten: Esri, OpenStreetMap, OpenTopoMap und basemap.de erhalten den Kartenausschnitt, den du ansiehst.",
        "Wetter: Open-Meteo erhält die Koordinaten von Standorten ohne PLZ-Hagelzone. Das lässt sich abschalten.",
        "Hagelbeobachtungen: Die offenen Daten des Deutschen Wetterdienstes werden geladen, ohne einen Standort zu senden.",
        "Händlerverzeichnis (Overture Maps), Updates (GitHub) und das Erkennungsmodell (Hugging Face, sonst GitHub): Downloads ohne Portfoliodaten.",
        "Ein lizenzierter Hagelanbieter, ein KI-Anbieter oder eine eigene Datenquelle wird erst kontaktiert, wenn du sie einrichtest.",
      ],
      fr: [
        "Trouver l’adresse : Nominatim, Photon et les services d’adresses des Länder reçoivent l’adresse ou le texte recherché, Nominatim aussi le nom de la concession lorsque l’adresse seule n’est pas trouvée.",
        "Limites et bâtiments : Overpass (OpenStreetMap), les services cadastraux des Länder et la carte officielle des bâtiments reçoivent la zone autour du site.",
        "Images aériennes : Esri World Imagery avec son archive de versions antérieures et les services d’images des Länder reçoivent les tuiles d’image autour du site. Dans certains Länder, un service de données d’altitude est aussi interrogé.",
        "Fonds de carte : Esri, OpenStreetMap, OpenTopoMap et basemap.de reçoivent la partie de la carte que vous regardez.",
        "Météo : Open-Meteo reçoit les coordonnées des sites sans zone de grêle par code postal. Cela peut être désactivé.",
        "Observations de grêle : les données ouvertes du Deutscher Wetterdienst sont téléchargées sans envoyer aucun site.",
        "Annuaire des concessionnaires (Overture Maps), mises à jour (GitHub) et modèle de détection (Hugging Face, sinon GitHub) : téléchargements sans données de portefeuille.",
        "Un fournisseur de grêle sous licence, un fournisseur d’IA ou une source de données propre n’est contacté qu’une fois configuré.",
      ],
    },
    after: {
      en: [
        "Do not import confidential customer data unless you may share addresses with these services.",
      ],
      de: [
        "Importiere keine vertraulichen Kundendaten, wenn du Adressen nicht mit diesen Diensten teilen darfst.",
      ],
      fr: [
        "N’importez pas de données client confidentielles si vous n’êtes pas autorisé à partager des adresses avec ces services.",
      ],
    },
  },
  {
    id: "known-servers",
    title: {
      en: "Requests only to known servers",
      de: "Anfragen nur an bekannte Server",
      fr: "Requêtes uniquement vers des serveurs connus",
    },
    body: {
      en: [
        "The app’s background process sends a request only to this computer, to a service built into the app, or to an address saved in the settings or set by your IT, and beyond this computer only encrypted (HTTPS). Anything else is refused with the message “Request not sent: the server is neither one of the app’s services nor an address from the settings.”",
      ],
      de: [
        "Der Hintergrundprozess der App sendet eine Anfrage nur an diesen Computer, an einen in die App eingebauten Dienst oder an eine Adresse aus den Einstellungen oder von eurer IT, und über diesen Computer hinaus nur verschlüsselt (HTTPS). Alles andere wird abgelehnt mit der Meldung „Anfrage nicht gesendet: Der Server gehört weder zu den Diensten der App noch zu einer Adresse aus den Einstellungen.“",
      ],
      fr: [
        "Le processus d’arrière-plan de l’application n’envoie une requête qu’à cet ordinateur, à un service intégré à l’application ou à une adresse enregistrée dans les réglages ou fixée par votre service informatique, et au-delà de cet ordinateur uniquement de façon chiffrée (HTTPS). Tout le reste est refusé avec le message « Requête non envoyée : le serveur ne fait partie ni des services de l'application ni d'une adresse des paramètres. »",
      ],
    },
  },
  {
    id: "offline",
    title: { en: "Without a network", de: "Ohne Netz", fr: "Sans réseau" },
    body: {
      en: [
        "The app starts without a network and shows your saved portfolios with all their results. You can review, change parameters, write notes and export.",
        "A new analysis needs the network for address, boundary and aerial image. For a site you analyzed before, it often works from the local cache. When no image can be loaded, the site shows “not counted, image unavailable”; analyze it again later. AI features with a cloud provider report an error.",
      ],
      de: [
        "Die App startet ohne Netz und zeigt deine gespeicherten Portfolios mit allen Ergebnissen. Du kannst prüfen, Parameter ändern, Notizen schreiben und exportieren.",
        "Eine neue Analyse braucht das Netz für Adresse, Grenze und Luftbild. Bei einem schon analysierten Standort klappt sie oft aus dem lokalen Cache. Ist kein Bild ladbar, zeigt der Standort „nicht gezählt, Luftbild nicht verfügbar“; analysiere ihn später neu. KI-Funktionen mit einem Cloud-Anbieter melden einen Fehler.",
      ],
      fr: [
        "L’application démarre sans réseau et affiche vos portefeuilles enregistrés avec tous leurs résultats. Vous pouvez vérifier, modifier des paramètres, écrire des notes et exporter.",
        "Une nouvelle analyse a besoin du réseau pour l’adresse, la limite et l’image aérienne. Pour un site déjà analysé, elle fonctionne souvent depuis le cache local. Si aucune image ne peut être chargée, le site affiche « non compté, image indisponible » ; relancez son analyse plus tard. Les fonctions IA avec un fournisseur cloud signalent une erreur.",
      ],
    },
  },
];

const PRIVACY_LINK: Localized<[string, string, string]> = {
  en: ["The complete list of services and what each receives is in the ", "privacy policy", "."],
  de: [
    "Die vollständige Liste der Dienste und was jeder erhält, steht in der ",
    "Datenschutzerklärung",
    " (auf Englisch).",
  ],
  fr: [
    "La liste complète des services et de ce que chacun reçoit figure dans la ",
    "politique de confidentialité",
    " (en anglais).",
  ],
};

function privacyPage(lang: Lang): React.ReactNode {
  const [before, label, after] = PRIVACY_LINK[lang];
  return (
    <>
      <Sections sections={PRIVACY} lang={lang} />
      <p className="text-muted-foreground">
        {before}
        <A href={repoFile("PRIVACY.md")}>{label}</A>
        {after}
      </p>
    </>
  );
}

export const PRIVACY_PAGE: Localized<React.ReactNode> = {
  en: privacyPage("en"),
  de: privacyPage("de"),
  fr: privacyPage("fr"),
};

const IT: Section[] = [
  {
    id: "installers",
    title: { en: "Installers", de: "Installer", fr: "Installateurs" },
    body: {
      en: [
        "The releases carry a `.dmg` (macOS) and an `.exe` (Windows) for single users. For central rollout there is also a `.pkg` that installs to /Applications and an `.msi` that installs per machine and silently. Both were added in December 2026, so check that the release you deploy carries them.",
        "The builds are not code-signed yet. Each release comes with SHA-256 checksums, a software bill of materials and build provenance to verify what you roll out.",
        "With the `.msi`, switch the update check off by policy: the built-in updater would otherwise install the per-user `.exe` build.",
      ],
      de: [
        "Die Releases enthalten eine `.dmg` (macOS) und eine `.exe` (Windows) für einzelne Nutzer. Für die zentrale Verteilung gibt es zusätzlich ein `.pkg`, das nach /Applications installiert, und ein `.msi`, das je Rechner und ohne Rückfragen installiert. Beide kamen im Dezember 2026 dazu; prüfe also, ob das Release, das du verteilst, sie enthält.",
        "Die Builds sind noch nicht code-signiert. Jedes Release bringt SHA-256-Prüfsummen, eine Software-Stückliste (SBOM) und Build-Provenienz mit, um zu prüfen, was du verteilst.",
        "Mit dem `.msi` schaltest du die Update-Prüfung per Richtlinie ab: Der eingebaute Updater würde sonst den `.exe`-Build je Benutzer installieren.",
      ],
      fr: [
        "Les versions contiennent un `.dmg` (macOS) et un `.exe` (Windows) pour les utilisateurs individuels. Pour un déploiement centralisé, il existe aussi un `.pkg` qui installe dans /Applications et un `.msi` qui installe par machine et en mode silencieux. Tous deux ont été ajoutés en décembre 2026 ; vérifiez donc que la version que vous déployez les contient.",
        "Les versions ne sont pas encore signées. Chaque version est fournie avec des sommes de contrôle SHA-256, une nomenclature logicielle (SBOM) et une attestation de provenance pour vérifier ce que vous déployez.",
        "Avec le `.msi`, désactivez la vérification des mises à jour par la politique : sinon, le programme de mise à jour intégré installerait la version `.exe` par utilisateur.",
      ],
    },
    more: {
      page: "installation",
      label: { en: "Installation", de: "Installation", fr: "Installation" },
    },
  },
  {
    id: "policy",
    title: {
      en: "One policy file for the machine",
      de: "Eine Richtliniendatei für den Rechner",
      fr: "Un fichier de politique pour la machine",
    },
    body: {
      en: [
        "A file named `policy.json` fixes settings for every user of a computer. The app reads it once at start and never writes it. A setting fixed there is shown in the app as “Set by your IT” and cannot be changed.",
        "It lies under `%ProgramData%\\Dealership Risk Mapping\\` on Windows, `/Library/Application Support/Dealership Risk Mapping/` on macOS and `/etc/dealership-risk-mapping/` on Linux. A file with an unknown key or a wrong value is ignored as a whole, so test it on one machine first.",
        "The keys:",
      ],
      de: [
        "Eine Datei namens `policy.json` legt Einstellungen für alle Benutzer eines Computers fest. Die App liest sie einmal beim Start und schreibt sie nie. Eine dort festgelegte Einstellung zeigt die App als „Von deiner IT festgelegt“ und lässt sie nicht ändern.",
        "Sie liegt unter Windows in `%ProgramData%\\Dealership Risk Mapping\\`, unter macOS in `/Library/Application Support/Dealership Risk Mapping/` und unter Linux in `/etc/dealership-risk-mapping/`. Eine Datei mit einem unbekannten Schlüssel oder einem falschen Wert wird als Ganzes ignoriert; teste sie also zuerst auf einem Rechner.",
        "Die Schlüssel:",
      ],
      fr: [
        "Un fichier nommé `policy.json` fixe des réglages pour tous les utilisateurs d’un ordinateur. L’application le lit une fois au démarrage et ne l’écrit jamais. Un réglage qui y est fixé s’affiche dans l’application comme « Défini par votre service informatique » et ne peut pas être modifié.",
        "Il se trouve sous `%ProgramData%\\Dealership Risk Mapping\\` sous Windows, `/Library/Application Support/Dealership Risk Mapping/` sous macOS et `/etc/dealership-risk-mapping/` sous Linux. Un fichier contenant une clé inconnue ou une valeur erronée est ignoré en entier ; testez-le donc d’abord sur une machine.",
        "Les clés :",
      ],
    },
    list: {
      en: [
        "`updateChecks`: the update check on or off.",
        "`ai.mode` with `off`, `local-only` or `allowed-hosts`, and `ai.allowedHosts`: whether and where AI requests may go.",
        "`agentGateway`: whether other AI tools on the computer may connect to the app.",
        "`environmentKeys`: with `false`, access keys from environment variables are ignored.",
        "`geocoding.nominatimUrl`, `geocoding.photonUrl` and `geocoding.cacheDays`: your own address services and how long lookups are kept (1 to 30 days).",
        "`openMeteo` with `off`, `commercial-only` or `allowed`: the weather service.",
        "`allowedHosts`: further servers for map images.",
        "`proxy.authServerAllowlist`, `proxy.authNegotiateDelegateAllowlist` and `proxy.prompt`: sign-in at the proxy.",
        "`screeningRun.maxAiCalls`, `.maxImages` and `.maxConsecutiveFailures`: upper limits for “Screening up to review”.",
      ],
      de: [
        "`updateChecks`: Update-Prüfung an oder aus.",
        "`ai.mode` mit `off`, `local-only` oder `allowed-hosts` und `ai.allowedHosts`: ob und wohin KI-Anfragen gehen dürfen.",
        "`agentGateway`: ob sich andere KI-Werkzeuge auf dem Computer mit der App verbinden dürfen.",
        "`environmentKeys`: mit `false` werden Zugangsschlüssel aus Umgebungsvariablen ignoriert.",
        "`geocoding.nominatimUrl`, `geocoding.photonUrl` und `geocoding.cacheDays`: eigene Adressdienste und wie lange Abfragen aufbewahrt werden (1 bis 30 Tage).",
        "`openMeteo` mit `off`, `commercial-only` oder `allowed`: der Wetterdienst.",
        "`allowedHosts`: weitere Server für Kartenbilder.",
        "`proxy.authServerAllowlist`, `proxy.authNegotiateDelegateAllowlist` und `proxy.prompt`: Anmeldung am Proxy.",
        "`screeningRun.maxAiCalls`, `.maxImages` und `.maxConsecutiveFailures`: Obergrenzen für „Screening bis zur Prüfung“.",
      ],
      fr: [
        "`updateChecks` : vérification des mises à jour activée ou non.",
        "`ai.mode` avec `off`, `local-only` ou `allowed-hosts`, et `ai.allowedHosts` : si et vers où les requêtes IA peuvent partir.",
        "`agentGateway` : si d’autres outils d’IA de l’ordinateur peuvent se connecter à l’application.",
        "`environmentKeys` : avec `false`, les clés d’accès des variables d’environnement sont ignorées.",
        "`geocoding.nominatimUrl`, `geocoding.photonUrl` et `geocoding.cacheDays` : vos propres services d’adresses et la durée de conservation des recherches (1 à 30 jours).",
        "`openMeteo` avec `off`, `commercial-only` ou `allowed` : le service météo.",
        "`allowedHosts` : serveurs supplémentaires pour les images de carte.",
        "`proxy.authServerAllowlist`, `proxy.authNegotiateDelegateAllowlist` et `proxy.prompt` : connexion au proxy.",
        "`screeningRun.maxAiCalls`, `.maxImages` et `.maxConsecutiveFailures` : plafonds pour le « Screening jusqu'à la vérification ».",
      ],
    },
  },
  {
    id: "network",
    title: {
      en: "Proxy, certificates and outgoing requests",
      de: "Proxy, Zertifikate und ausgehende Anfragen",
      fr: "Proxy, certificats et requêtes sortantes",
    },
    body: {
      en: [
        "The app uses the system’s proxy settings; it has no proxy setting of its own. Sign-in with the Windows or Kerberos account works without a prompt. A proxy that asks for a user name and password opens the dialog “Proxy sign-in”, where “Remember for this session” keeps the entry until the app closes; the password is never written to disk. `proxy.prompt: false` switches the dialog off.",
        "For TLS inspection, the app trusts the root certificates of the operating system’s store on Windows and macOS.",
        "The background process sends requests only to this computer, to the services built into the app and to addresses from the settings or the policy, and beyond this computer only via HTTPS. Every request carries the user agent `DealershipRiskMapping-Desktop/<version>`. The hosts the app contacts are listed in the privacy policy of the repository.",
      ],
      de: [
        "Die App nutzt die Proxy-Einstellungen des Systems; eine eigene Proxy-Einstellung hat sie nicht. Die Anmeldung mit dem Windows- oder Kerberos-Konto funktioniert ohne Rückfrage. Ein Proxy, der Benutzername und Passwort verlangt, öffnet den Dialog „Anmeldung am Proxy“; „Für diese Sitzung merken“ behält die Eingabe, bis die App schließt, und das Passwort wird nie auf die Festplatte geschrieben. `proxy.prompt: false` schaltet den Dialog ab.",
        "Für TLS-Inspektion vertraut die App unter Windows und macOS den Stammzertifikaten aus dem Speicher des Betriebssystems.",
        "Der Hintergrundprozess sendet Anfragen nur an diesen Computer, an die in die App eingebauten Dienste und an Adressen aus Einstellungen oder Richtlinie, über diesen Computer hinaus nur per HTTPS. Jede Anfrage trägt den User-Agent `DealershipRiskMapping-Desktop/<version>`. Die Hosts, die die App kontaktiert, stehen in der Datenschutzerklärung im Repository.",
      ],
      fr: [
        "L’application utilise les réglages de proxy du système ; elle n’a pas de réglage de proxy propre. La connexion avec le compte Windows ou Kerberos fonctionne sans invite. Un proxy qui demande un nom d’utilisateur et un mot de passe ouvre la boîte de dialogue « Connexion au proxy », où « Mémoriser pour cette session » conserve la saisie jusqu’à la fermeture de l’application ; le mot de passe n’est jamais écrit sur le disque. `proxy.prompt: false` désactive la boîte de dialogue.",
        "Pour l’inspection TLS, l’application fait confiance aux certificats racine du magasin du système d’exploitation sous Windows et macOS.",
        "Le processus d’arrière-plan n’envoie des requêtes qu’à cet ordinateur, aux services intégrés à l’application et aux adresses des réglages ou de la politique, et au-delà de cet ordinateur uniquement en HTTPS. Chaque requête porte l’agent utilisateur `DealershipRiskMapping-Desktop/<version>`. Les hôtes contactés par l’application sont listés dans la politique de confidentialité du dépôt.",
      ],
    },
  },
  {
    id: "data",
    title: {
      en: "Where the data lies",
      de: "Wo die Daten liegen",
      fr: "Où se trouvent les données",
    },
    body: {
      en: [
        "Each user has a data folder: `%APPDATA%\\Dealership Risk Mapping` on Windows, `~/Library/Application Support/Dealership Risk Mapping` on macOS and `~/.config/Dealership Risk Mapping` on Linux. It holds the database `dealership-risk.db` (portfolios, settings, encrypted access keys, AI record book), the cache `dealership-risk-cache.db`, which can be deleted, and the logs.",
        "The database is not encrypted by the app, so rely on full-disk encryption. Before a database update the app keeps a copy of the database (the newest three). Users create their own backups under Settings → Data sources → “Backup”; access keys in a backup can be read only by the same user on the same machine.",
      ],
      de: [
        "Jeder Benutzer hat einen Datenordner: unter Windows `%APPDATA%\\Dealership Risk Mapping`, unter macOS `~/Library/Application Support/Dealership Risk Mapping` und unter Linux `~/.config/Dealership Risk Mapping`. Er enthält die Datenbank `dealership-risk.db` (Portfolios, Einstellungen, verschlüsselte Zugangsschlüssel, KI-Protokollbuch), den Cache `dealership-risk-cache.db`, der gelöscht werden kann, und die Protokolle.",
        "Die App verschlüsselt die Datenbank nicht; verlasst euch deshalb auf die Festplattenverschlüsselung. Vor einer Datenbankaktualisierung behält die App eine Kopie der Datenbank (die neuesten drei). Eigene Backups erstellen Benutzer unter Einstellungen → Datenquellen → „Datensicherung“; Zugangsschlüssel in einem Backup kann nur derselbe Benutzer auf demselben Rechner lesen.",
      ],
      fr: [
        "Chaque utilisateur a un dossier de données : `%APPDATA%\\Dealership Risk Mapping` sous Windows, `~/Library/Application Support/Dealership Risk Mapping` sous macOS et `~/.config/Dealership Risk Mapping` sous Linux. Il contient la base `dealership-risk.db` (portefeuilles, réglages, clés d’accès chiffrées, journal de l’IA), le cache `dealership-risk-cache.db`, qui peut être supprimé, et les journaux.",
        "L’application ne chiffre pas la base ; appuyez-vous donc sur le chiffrement du disque. Avant une mise à jour de la base, l’application en garde une copie (les trois plus récentes). Les utilisateurs créent leurs propres sauvegardes dans Réglages → Sources de données → « Sauvegarde » ; les clés d’accès d’une sauvegarde ne sont lisibles que par le même utilisateur sur la même machine.",
      ],
    },
    more: {
      page: "privacy",
      label: { en: "Privacy & data", de: "Datenschutz & Daten", fr: "Confidentialité & données" },
    },
  },
  {
    id: "move-to-another-computer",
    title: { en: "Moving to another computer", de: "Umzug auf einen anderen Computer", fr: "Passer à un autre ordinateur" },
    body: {
      en: ["A backup carries your data, but not the image cache, access keys and server addresses:"],
      de: ["Ein Backup nimmt deine Daten mit, aber nicht den Bild-Cache, Zugangsschlüssel und Serveradressen:"],
      fr: ["Une sauvegarde emporte vos données, mais pas le cache d’images, les clés d’accès ni les adresses de serveurs :"],
    },
    list: {
      en: [
        "On the old computer: Settings → Data sources → “Backup” → “Create backup”. Copy the file to the new computer. It is not encrypted and contains the portfolio data.",
        "On the new computer: install the same or a newer app version. A backup from a newer version is refused with “Update the app first.”",
        "Choose “Restore backup”. This replaces all data on the new computer and restarts the app; the previous database stays as a copy in the data folder.",
        "Set up AI and other services again: access keys and your own server addresses.",
        "Open a portfolio and compare the totals with the old computer.",
      ],
      de: [
        "Auf dem alten Computer: Einstellungen → Datenquellen → „Datensicherung“ → „Backup erstellen“. Kopiere die Datei auf den neuen Computer. Sie ist nicht verschlüsselt und enthält die Portfoliodaten.",
        "Auf dem neuen Computer: dieselbe oder eine neuere App-Version installieren. Ein Backup aus einer neueren Version lehnt die App ab: „Aktualisiere zuerst die App.“",
        "„Backup wiederherstellen“ wählen. Das ersetzt alle Daten auf dem neuen Computer und startet die App neu; die bisherige Datenbank bleibt als Kopie im Datenordner.",
        "KI und andere Dienste neu einrichten: Zugangsschlüssel und eigene Serveradressen.",
        "Ein Portfolio öffnen und die Summen mit dem alten Computer vergleichen.",
      ],
      fr: [
        "Sur l’ancien ordinateur : Réglages → Sources de données → « Sauvegarde » → « Créer une sauvegarde ». Copiez le fichier sur le nouvel ordinateur. Il n’est pas chiffré et contient les données du portefeuille.",
        "Sur le nouvel ordinateur : installez la même version de l’application ou une plus récente. Une sauvegarde d’une version plus récente est refusée : « Mettez d’abord l’application à jour. »",
        "Choisissez « Restaurer une sauvegarde ». Cela remplace toutes les données du nouvel ordinateur et redémarre l’application ; la base précédente reste en copie dans le dossier de données.",
        "Configurez à nouveau l’IA et les autres services : clés d’accès et adresses de vos propres serveurs.",
        "Ouvrez un portefeuille et comparez les totaux avec l’ancien ordinateur.",
      ],
    },
    after: {
      en: ["To hand over a single portfolio, use the [portfolio file (.drm)](reports#exports) instead. For central backups, copy the data folder only while the app is closed; a copy taken while it runs can miss the latest changes."],
      de: ["Für ein einzelnes Portfolio nimm stattdessen die [Portfolio-Datei (.drm)](reports#exports). Zentrale Backups des Datenordners nur bei geschlossener App ziehen; einer Kopie im laufenden Betrieb können die letzten Änderungen fehlen."],
      fr: ["Pour transmettre un seul portefeuille, utilisez plutôt le [fichier portefeuille (.drm)](reports#exports). Pour des sauvegardes centralisées, copiez le dossier de données seulement quand l’application est fermée ; une copie faite pendant son fonctionnement peut manquer les dernières modifications."],
    },
  },
  {
    id: "updates-and-old-results",
    title: { en: "Updates and stored results", de: "Updates und gespeicherte Ergebnisse", fr: "Mises à jour et résultats enregistrés" },
    body: {
      en: [
        "An update never recounts a site by itself. A new detection model applies to new counts only; stored counts stay until a site is analyzed again. When a newer recommended model is available, the settings say so.",
        "When an update brings a new risk model, the dashboard says how many sites were scored with the older one and offers “Recalculate”. This uses the stored counts.",
        "Roll out a new version between two portfolio reviews, not during one, and have users save a snapshot first. An older app does not open a database that a newer one has updated; going back needs the copy the app made before the update.",
      ],
      de: [
        "Ein Update zählt keinen Standort von selbst neu. Ein neues Erkennungsmodell gilt nur für neue Zählungen; gespeicherte Zahlen bleiben, bis ein Standort neu analysiert wird. Gibt es ein neueres empfohlenes Modell, sagen das die Einstellungen.",
        "Bringt ein Update ein neues Risikomodell mit, nennt das Dashboard, wie viele Standorte noch mit dem älteren berechnet sind, und bietet „Neu berechnen“ an. Das nutzt die gespeicherten Zählungen.",
        "Verteilt eine neue Version zwischen zwei Portfolio-Prüfungen, nicht mitten in einer, und lasst die Benutzer vorher den Stand speichern. Eine ältere App öffnet keine Datenbank, die eine neuere aktualisiert hat; der Weg zurück führt über die Kopie, die die App vor dem Update angelegt hat.",
      ],
      fr: [
        "Une mise à jour ne recompte jamais un site d’elle-même. Un nouveau modèle de détection ne vaut que pour les nouveaux comptages ; les nombres enregistrés restent jusqu’à une nouvelle analyse du site. Si un modèle recommandé plus récent est disponible, les réglages l’indiquent.",
        "Si une mise à jour apporte un nouveau modèle de risque, le tableau de bord indique combien de sites ont été calculés avec l’ancien et propose « Recalculer ». Les comptages enregistrés sont réutilisés.",
        "Déployez une nouvelle version entre deux examens de portefeuille, pas pendant, et demandez aux utilisateurs d’enregistrer l’état auparavant. Une application plus ancienne n’ouvre pas une base mise à jour par une version plus récente ; le retour passe par la copie que l’application a faite avant la mise à jour.",
      ],
    },
  },
];

const IT_LINK: Localized<[string, string, string]> = {
  en: [
    "Silent installation, a policy example, updates and rollback, and logs and diagnostics are in the ",
    "admin guide",
    " in the repository.",
  ],
  de: [
    "Installation ohne Rückfragen, ein Richtlinienbeispiel, Updates und Rollback sowie Protokolle und Diagnose stehen im ",
    "Admin-Handbuch",
    " im Repository (auf Englisch).",
  ],
  fr: [
    "L’installation silencieuse, un exemple de politique, les mises à jour et le retour arrière ainsi que les journaux et le diagnostic figurent dans le ",
    "guide d’administration",
    " du dépôt (en anglais).",
  ],
};

function itPage(lang: Lang): React.ReactNode {
  const [before, label, after] = IT_LINK[lang];
  return (
    <>
      <Sections sections={IT} lang={lang} />
      <p className="text-muted-foreground">
        {before}
        <A href={repoFile("docs/admin-guide.md")}>{label}</A>
        {after}
      </p>
    </>
  );
}

export const IT_PAGE: Localized<React.ReactNode> = {
  en: itPage("en"),
  de: itPage("de"),
  fr: itPage("fr"),
};
