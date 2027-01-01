import { Fragment } from "react";
import { A, Code, H2 } from "@/components/docs-blocks";
import { DocsFigure, type Figure } from "@/components/docs-figure";
import { type DocSlug, isDocSlug } from "@/lib/docs-pages";
import type { Lang, Localized } from "@/lib/i18n";
import { sitePath } from "@/lib/site";

/**
 * The plain-language pages: every setting explained (the app's ⓘ links to
 * the anchors here, so keep the ids stable) and a glossary. Written for
 * underwriters, not developers.
 */

export type Section = {
  id: string;
  title: Localized;
  /** Paragraphs; the first is the short answer. */
  body: Localized<string[]>;
  /** Optional bullet list after the paragraphs. */
  list?: Localized<string[]>;
  /** Optional paragraphs after the list. */
  after?: Localized<string[]>;
  /** Optional table after the text; cells may use the inline marks of `rich`. */
  table?: { head: Localized<string[]>; rows: Localized<string[][]> };
  /** Optional screenshot, placed after the first paragraph. */
  figure?: Figure;
  /** Optional link to a page with more detail. */
  more?: { page: DocSlug; label: Localized };
};

const SETTINGS_INTRO: Localized = {
  en: "The settings apply to every portfolio on this computer. You do not need to change anything: without changes the app works with the recommended defaults and without AI. Each card in the app has an ⓘ that opens a short version of the matching section below.",
  de: "Die Einstellungen gelten für alle Portfolios auf diesem Computer. Ändern musst du nichts: Ohne Änderung arbeitet die App mit den empfohlenen Voreinstellungen und ohne KI. Jede Karte in der App hat ein ⓘ, das eine Kurzfassung des passenden Abschnitts unten zeigt.",
  fr: "Les réglages s’appliquent à tous les portefeuilles sur cet ordinateur. Vous n’avez rien à modifier : sans changement, l’application fonctionne avec les réglages recommandés et sans IA. Chaque carte de l’application a un ⓘ qui affiche un résumé de la section correspondante ci-dessous.",
};

const SETTINGS_TABS: Localized = {
  en: "There are three tabs, and each opens on its main card; the other cards are folded and show a one-line summary. General: appearance, language, your short name, how vehicles look on the map, and “App & support” with updates, diagnostics and deleting all data. AI (optional): everything that needs an AI. Data sources: where hail, imagery and location data come from, the weather service and the backup. A setting your IT has fixed is shown as “Set by your IT”.",
  de: "Es gibt drei Tabs, und jeder öffnet mit seiner Hauptkarte; die übrigen Karten sind eingeklappt und zeigen eine Zeile Zusammenfassung. Allgemein: Erscheinungsbild, Sprache, dein Kürzel, Aussehen der Fahrzeuge auf der Karte und „App & Support“ mit Updates, Diagnose und dem Löschen aller Daten. KI (optional): alles, was eine KI braucht. Datenquellen: woher Hagel-, Luftbild- und Standortdaten kommen, der Wetterdienst und die Datensicherung. Eine Einstellung, die eure IT festgelegt hat, trägt den Hinweis „Von deiner IT festgelegt“.",
  fr: "Il y a trois onglets, et chacun s’ouvre sur sa carte principale ; les autres cartes sont repliées et affichent un résumé d’une ligne. Général : apparence, langue, vos initiales, affichage des véhicules sur la carte et « Application et support » avec les mises à jour, le diagnostic et la suppression de toutes les données. IA (facultatif) : tout ce qui nécessite une IA. Sources de données : origine des données de grêle, d’imagerie et de localisation, le service météo et la sauvegarde. Un réglage fixé par votre service informatique porte la mention « Défini par votre service informatique ».",
};

const SETTINGS: Section[] = [
  {
    id: "ai-assistant",
    title: { en: "AI assistant", de: "KI-Assistent", fr: "Assistant IA" },
    body: {
      en: [
        "Optional. A language model (large language model, LLM) is an AI that understands and writes text, such as the model behind ChatGPT. In the app it explains results, writes memos and messages to dealers, orders the review queue and answers questions in the chat. Vehicle counts, hail zones, amounts and EAL are always computed by the app; the AI only quotes them.",
        "Which provider? OpenAI, Anthropic Claude and Google Gemini are fast and good, cost per use and receive the data each feature needs. A local model (for example with Ollama) costs nothing and keeps everything on your computer, but answers more slowly and needs enough memory; on 16 GB only small models run well. “Own server” is for a company server or proxy that your IT provides. If in doubt, ask your IT or data protection team whether a cloud provider is allowed.",
        "Access key (API key): a password that lets the app use your account with the provider. You create it in the provider’s web console (OpenAI: platform.openai.com, Anthropic: console.anthropic.com, Google: aistudio.google.com). The app stores it encrypted in your operating system’s keychain. “Advanced: company proxy” stays empty unless your IT gives you an address.",
      ],
      de: [
        "Optional. Ein Sprachmodell (Large Language Model, LLM) ist eine KI, die Text versteht und schreibt, etwa das Modell hinter ChatGPT. In der App erklärt es Ergebnisse, schreibt Memos und Nachrichten an Händler, ordnet die Prüfliste und beantwortet Fragen im Chat. Fahrzeugzahlen, Hagelzonen, Beträge und EAL rechnet immer die App; die KI zitiert sie nur.",
        "Welcher Anbieter? OpenAI, Anthropic Claude und Google Gemini sind schnell und gut, kosten je Nutzung und erhalten die Daten, die die jeweilige Funktion braucht. Ein lokales Modell (etwa mit Ollama) kostet nichts und lässt alles auf deinem Computer, antwortet aber langsamer und braucht genug Arbeitsspeicher; mit 16 GB laufen nur kleine Modelle gut. „Eigener Server“ ist für einen Firmenserver oder Proxy, den die IT bereitstellt. Ob ein Cloud-Anbieter erlaubt ist, klärt im Zweifel die IT oder der Datenschutz.",
        "Zugangsschlüssel (API-Key): ein Passwort, mit dem die App dein Konto beim Anbieter nutzt. Du erstellst ihn in der Web-Konsole des Anbieters (OpenAI: platform.openai.com, Anthropic: console.anthropic.com, Google: aistudio.google.com). Die App speichert ihn verschlüsselt im Schlüsselbund des Betriebssystems. „Erweitert: Firmen-Proxy“ bleibt leer, außer die IT nennt dir eine Adresse.",
      ],
      fr: [
        "Facultatif. Un modèle de langage (large language model, LLM) est une IA qui comprend et écrit du texte, comme le modèle derrière ChatGPT. Dans l’application, il explique les résultats, rédige des notes et des messages aux concessionnaires, ordonne la file de contrôle et répond aux questions dans le chat. Le nombre de véhicules, les zones de grêle, les montants et l’EAL sont toujours calculés par l’application ; l’IA ne fait que les citer.",
        "Quel fournisseur ? OpenAI, Anthropic Claude et Google Gemini sont rapides et performants, facturés à l’usage et reçoivent les données dont chaque fonction a besoin. Un modèle local (par exemple avec Ollama) ne coûte rien et garde tout sur votre ordinateur, mais répond plus lentement et demande assez de mémoire ; avec 16 Go, seuls les petits modèles tournent bien. « Serveur propre » sert pour un serveur d’entreprise ou un proxy fourni par le service informatique. En cas de doute, le service informatique ou la protection des données décide si un fournisseur cloud est autorisé.",
        "Clé d’accès (clé API) : un mot de passe qui permet à l’application d’utiliser votre compte chez le fournisseur. Vous la créez dans la console web du fournisseur (OpenAI : platform.openai.com, Anthropic : console.anthropic.com, Google : aistudio.google.com). L’application la stocke chiffrée dans le trousseau du système. « Avancé : proxy d’entreprise » reste vide, sauf si le service informatique vous donne une adresse.",
      ],
    },
    more: { page: "privacy", label: { en: "What each feature sends", de: "Was jede Funktion sendet", fr: "Ce que chaque fonction envoie" } },
  },
  {
    id: "site-questions",
    title: { en: "Site questions on the aerial image", de: "Standort-Fragen am Luftbild", fr: "Questions sur le site à partir de l’image aérienne" },
    body: {
      en: [
        "Optional. Every location has fixed questions: hail nets, canopies, a parking deck, the share of vehicles in the open, whether the boundary fits, construction, whether it is a dealership at all. You can answer them by hand; an image model can pre-answer them on the aerial image.",
        "A decision model answers with a probability for “yes” (for example 85 %) instead of a sentence. The app shows these probabilities only after it compared them with your own answers on at least 20 locations and found thresholds at which “yes” and “no” are right in at least 90 % of cases. An answer given by hand always wins. With Ollama or a server on this computer, the image never leaves the computer.",
        "The same card holds the limits for “Screening up to review”: AI requests per run, aerial images per run (50 each by default) and how many failures in a row stop the run (3).",
      ],
      de: [
        "Optional. Zu jedem Standort gibt es feste Fragen: Hagelnetze, Überdachungen, Parkdeck, Anteil der Fahrzeuge im Freien, ob die Grenze passt, Baustelle, ob es überhaupt ein Autohaus ist. Du kannst sie von Hand beantworten; ein Bildmodell kann sie am Luftbild vorab beantworten.",
        "Ein Decision-Modell antwortet mit einer Wahrscheinlichkeit für „ja“ (etwa 85 %) statt mit einem Satz. Diese Wahrscheinlichkeiten zeigt die App erst, wenn sie sie an mindestens 20 Standorten mit euren eigenen Antworten verglichen und Schwellen gefunden hat, bei denen „ja“ und „nein“ in mindestens 90 % der Fälle stimmen. Eine Antwort von Hand geht immer vor. Mit Ollama oder einem Server auf diesem Computer verlässt das Bild den Computer nicht.",
        "Dieselbe Karte enthält die Grenzen für „Screening bis zur Prüfung“: KI-Anfragen je Lauf, Luftbilder je Lauf (ab Werk je 50) und nach wie vielen Fehlern in Folge der Lauf abbricht (3).",
      ],
      fr: [
        "Facultatif. Chaque site a des questions fixes : filets anti-grêle, auvents, parking à étages, part des véhicules en plein air, limite correcte, travaux, s’agit-il bien d’un concessionnaire. Vous pouvez y répondre à la main ; un modèle d’image peut y répondre à l’avance à partir de l’image aérienne.",
        "Un modèle de décision répond par une probabilité pour « oui » (par exemple 85 %) plutôt que par une phrase. L’application n’affiche ces probabilités qu’après les avoir comparées à vos propres réponses sur au moins 20 sites et trouvé des seuils où « oui » et « non » sont justes dans au moins 90 % des cas. Une réponse donnée à la main l’emporte toujours. Avec Ollama ou un serveur sur cet ordinateur, l’image ne quitte pas l’ordinateur.",
        "La même carte contient les limites du « Screening jusqu'à la vérification » : requêtes IA par exécution, images aériennes par exécution (50 chacune par défaut) et le nombre d’échecs consécutifs qui arrête l’exécution (3).",
      ],
    },
  },
  {
    id: "ai-record-book",
    title: { en: "AI record book", de: "KI-Protokollbuch", fr: "Journal IA" },
    body: {
      en: [
        "Lists every request to an AI provider and every call by another AI tool, with the text sent and the answer. It stays on this computer. You can limit, export, clear or switch it off here. [What it records](ai-memo#control)",
      ],
      de: [
        "Führt jede Anfrage an einen KI-Anbieter und jeden Aufruf durch ein anderes KI-Werkzeug auf, mit gesendetem Text und Antwort. Es bleibt auf diesem Computer. Du kannst es hier begrenzen, exportieren, leeren oder abschalten. [Was es festhält](ai-memo#control)",
      ],
      fr: [
        "Liste chaque requête à un fournisseur d’IA et chaque appel d’un autre outil d’IA, avec le texte envoyé et la réponse. Il reste sur cet ordinateur. Vous pouvez ici le limiter, l’exporter, le vider ou le désactiver. [Ce qu’il enregistre](ai-memo#control)",
      ],
    },
  },
  {
    id: "mcp",
    title: { en: "Your own data sources in the chat (MCP)", de: "Eigene Datenquellen im Chat (MCP)", fr: "Vos sources de données dans le chat (MCP)" },
    body: {
      en: [
        "For IT; on the AI tab, folded like every card there. MCP (Model Context Protocol) is an open standard through which AI assistants use tools and data of other programs. If your IT runs an MCP server, for example in front of a claims database, the chat can look things up there.",
        "The chat only uses tools the server marks as read-only and that you tick. It needs an AI provider. The app does not check what the server returns and marks it in the chat as an external source.",
      ],
      de: [
        "Für die IT; im Reiter KI, eingeklappt wie alle Karten dort. MCP (Model Context Protocol) ist ein offener Standard, über den KI-Assistenten Werkzeuge und Daten anderer Programme nutzen. Betreibt eure IT einen MCP-Server, etwa vor einer Schadendatenbank, kann der Chat dort nachschlagen.",
        "Der Chat nutzt nur Werkzeuge, die der Server als nur lesend kennzeichnet und die du ankreuzt. Er braucht einen KI-Anbieter. Was der Server zurückgibt, prüft die App nicht und kennzeichnet es im Chat als externe Quelle.",
      ],
      fr: [
        "Pour le service informatique ; dans l’onglet IA, replié comme toutes les cartes. MCP (Model Context Protocol) est un standard ouvert par lequel les assistants IA utilisent les outils et les données d’autres programmes. Si votre service informatique exploite un serveur MCP, par exemple devant une base de sinistres, le chat peut y faire des recherches.",
        "Le chat n’utilise que les outils que le serveur marque en lecture seule et que vous cochez. Il a besoin d’un fournisseur d’IA. L’application ne vérifie pas ce que renvoie le serveur et l’indique dans le chat comme source externe.",
      ],
    },
  },
  {
    id: "agent-gateway",
    title: { en: "Access for other AI tools", de: "Zugriff für andere KI-Werkzeuge", fr: "Accès pour d’autres outils IA" },
    body: {
      en: [
        "Off by default. Lets AI programs on this computer, such as Claude Desktop, read the portfolio and, with a second switch, operate the app. They get in only with a token, never receive notes, street addresses, coordinates or lot boundaries, and may send what they read to their own AI model. IT can [block this access](it-admin#policy).",
      ],
      de: [
        "Ab Werk aus. Lässt KI-Programme auf diesem Computer, etwa Claude Desktop, das Portfolio lesen und mit einem zweiten Schalter die App bedienen. Zugriff haben sie nur mit einem Token. Notizen, Straßenadressen, Koordinaten und Grundstücksgrenzen erhalten sie nie; was sie lesen, können sie an ihr eigenes KI-Modell senden. Die IT kann [diesen Zugriff sperren](it-admin#policy).",
      ],
      fr: [
        "Désactivé par défaut. Permet à des programmes d’IA de cet ordinateur, comme Claude Desktop, de lire le portefeuille et, avec un second interrupteur, de piloter l’application. Ils n’y accèdent qu’avec un jeton, ne reçoivent jamais les notes, adresses, coordonnées ni limites de terrain, et peuvent envoyer ce qu’ils lisent à leur propre modèle d’IA. Le service informatique peut [bloquer cet accès](it-admin#policy).",
      ],
    },
  },
  {
    id: "hail-source",
    title: { en: "Hail data source", de: "Hagel-Datenquelle", fr: "Source des données grêle" },
    body: {
      en: [
        "The hail score says how exposed a location is to hail. Together with the vehicle count the app derives the expected annual loss (EAL) from it. The default is the screening: the hail zone of the postcode from the app’s own zoning model (as of 2024, not a GDV or tariff zone), otherwise an estimate from weather data (Open-Meteo).",
        "If you have a contract with a provider such as Swiss Re CatNet or Munich Re Location Risk Intelligence, your IT can connect it; only the hail value is used. If the provider fails or has no value, the screening steps in. The screening is an approximation, not a catastrophe model, and the free Open-Meteo interface is licensed for non-commercial use only.",
      ],
      de: [
        "Der Hagel-Score sagt, wie stark ein Standort von Hagel bedroht ist. Zusammen mit der Fahrzeugzahl rechnet die App daraus den erwarteten Jahresschaden (EAL). Standard ist das Screening: die Hagelzone der Postleitzahl aus dem eigenen Zonierungsmodell der App (Stand 2024, keine GDV- oder Tarifzone), sonst eine Schätzung aus Wetterdaten (Open-Meteo).",
        "Habt ihr einen Vertrag mit einem Anbieter wie Swiss Re CatNet oder Munich Re Location Risk Intelligence, kann die IT ihn anbinden; verwendet wird nur der Hagelwert. Fällt der Anbieter aus oder hat keinen Wert, springt das Screening ein. Das Screening ist eine Näherung, kein Katastrophenmodell, und die kostenlose Open-Meteo-Schnittstelle ist nur für nicht-kommerzielle Nutzung freigegeben.",
      ],
      fr: [
        "Le score grêle indique à quel point un site est exposé à la grêle. Avec le nombre de véhicules, l’application en déduit la perte annuelle attendue (EAL). Par défaut, le screening s’applique : la zone de grêle du code postal issue du modèle de zonage propre à l’application (état 2024, ni zone GDV ni zone tarifaire), sinon une estimation à partir de données météo (Open-Meteo).",
        "Si vous avez un contrat avec un fournisseur comme Swiss Re CatNet ou Munich Re Location Risk Intelligence, le service informatique peut le connecter ; seule la valeur grêle est utilisée. Si le fournisseur est indisponible ou n’a pas de valeur, le screening prend le relais. Le screening est une approximation, pas un modèle catastrophe, et l’interface gratuite d’Open-Meteo n’est autorisée que pour un usage non commercial.",
      ],
    },
    more: { page: "hail-model", label: { en: "Hail risk scoring", de: "Hagelrisiko-Bewertung", fr: "Évaluation du risque de grêle" } },
  },
  {
    id: "imagery",
    title: { en: "Imagery source", de: "Luftbildquelle", fr: "Source d’imagerie" },
    body: {
      en: ["Keep “Automatic”. It picks the sharpest recent aerial image per location, which is what vehicle counting needs. Why, and how much a coarser image costs in counted vehicles, is on its own page."],
      de: ["„Automatisch“ beibehalten. Es nimmt je Standort das schärfste aktuelle Luftbild, und genau das braucht die Fahrzeugzählung. Warum, und wie viele Fahrzeuge ein gröberes Bild kostet, steht auf einer eigenen Seite."],
      fr: ["Gardez « Automatique ». Il choisit l’image aérienne récente la plus nette par site, ce dont le comptage des véhicules a besoin. Pourquoi, et combien de véhicules une image plus grossière fait perdre, figure sur une page dédiée."],
    },
    more: { page: "imagery", label: { en: "Aerial imagery", de: "Luftbilder", fr: "Imagerie aérienne" } },
  },
  {
    id: "detection-model",
    title: { en: "Vehicle detection", de: "Fahrzeugerkennung", fr: "Détection des véhicules" },
    figure: {
      shot: "settings-vehicle-detection",
      caption: {
        en: "Settings → Data sources → “Vehicle detection”.",
        de: "Einstellungen → Datenquellen → „Fahrzeugerkennung“.",
        fr: "Réglages → Sources de données → « Détection des véhicules ».",
      },
      legend: {
        en: ["“Installed”: vehicles are counted. “Not installed”: they are only estimated.", "Shows the version in use and lets you change the model."],
        de: ["„Installiert“: Fahrzeuge werden gezählt. „Nicht installiert“: Sie werden nur geschätzt.", "Zeigt die verwendete Version und lässt dich das Modell wechseln."],
        fr: ["« Installé » : les véhicules sont comptés. « Non installé » : ils sont seulement estimés.", "Affiche la version utilisée et permet de changer de modèle."],
      },
    },
    body: {
      en: [
        "Nothing to do as a rule: the installers contain the detection model, and the card shows “Installed”. The model counts vehicles on the aerial image on this computer.",
        "If the card shows “Not installed”, choose “Install detection model”. Without the model the app only estimates the vehicles from the lot area, marks that as an estimate and shows no hail EAL. After installing, analyze the estimated sites again.",
      ],
      de: [
        "In der Regel ist nichts zu tun: Die Installer enthalten das Erkennungsmodell, und die Karte zeigt „Installiert“. Das Modell zählt die Fahrzeuge im Luftbild auf diesem Computer.",
        "Zeigt die Karte „Nicht installiert“, wähle „Erkennungsmodell installieren“. Ohne Modell schätzt die App die Fahrzeuge nur aus der Grundstücksfläche, markiert das als Schätzung und zeigt keine Hagel-EAL. Analysiere die geschätzten Standorte nach der Installation neu.",
      ],
      fr: [
        "En général, rien à faire : les programmes d’installation contiennent le modèle de détection, et la carte affiche « Installé ». Le modèle compte les véhicules sur l’image aérienne, sur cet ordinateur.",
        "Si la carte affiche « Non installé », choisissez « Installer le modèle de détection ». Sans modèle, l’application estime seulement les véhicules à partir de la surface du terrain, le signale comme estimation et n’affiche pas d’EAL grêle. Après l’installation, relancez l’analyse des sites estimés.",
      ],
    },
    more: { page: "detection-model", label: { en: "Vehicle detection", de: "Fahrzeugerkennung", fr: "Détection des véhicules" } },
  },
  {
    id: "dealer-directory",
    title: { en: "Dealer directory (Overture Maps)", de: "Händlerverzeichnis (Overture Maps)", fr: "Annuaire des concessionnaires (Overture Maps)" },
    body: {
      en: ["Optional. Adds about 44,000 dealers in Germany to the location search that are often missing from OpenStreetMap. Worth it if the search does not find a dealer. One-time download of about 500 MB; only the dealers are kept."],
      de: ["Optional. Ergänzt die Standortsuche um rund 44.000 Händler in Deutschland, die in OpenStreetMap oft fehlen. Lohnt sich, wenn die Suche einen Händler nicht findet. Einmaliger Download von ca. 500 MB; behalten werden nur die Händler."],
      fr: ["Facultatif. Ajoute à la recherche environ 44 000 concessionnaires en Allemagne souvent absents d’OpenStreetMap. Utile si la recherche ne trouve pas un concessionnaire. Téléchargement unique d’environ 500 Mo ; seuls les concessionnaires sont conservés."],
    },
  },
  {
    id: "openstreetmap",
    title: { en: "OpenStreetMap data", de: "OpenStreetMap-Daten", fr: "Données OpenStreetMap" },
    body: {
      en: ["Dealer areas and websites of dealers come from OpenStreetMap, the free world map, through public servers (Overpass). Its buildings are used only where there are no official ones. Leave the field empty. Your IT can enter its own Overpass server if the public ones are often busy."],
      de: ["Händlerflächen und Websites der Händler kommen aus OpenStreetMap, der freien Weltkarte, über öffentliche Server (Overpass). Gebäude daraus nutzt die App nur, wo es keine amtlichen gibt. Das Feld leer lassen. Die IT kann einen eigenen Overpass-Server eintragen, wenn die öffentlichen oft ausgelastet sind."],
      fr: ["Les zones et les sites web des concessionnaires proviennent d’OpenStreetMap, la carte libre du monde, via des serveurs publics (Overpass). Ses bâtiments ne servent que là où il n’y en a pas d’officiels. Laissez le champ vide. Le service informatique peut indiquer son propre serveur Overpass si les serveurs publics sont souvent saturés."],
    },
  },
  {
    id: "weather-service",
    title: { en: "Weather service (Open-Meteo)", de: "Wetterdienst (Open-Meteo)", fr: "Service météo (Open-Meteo)" },
    body: {
      en: [
        "For a site without a postcode hail zone and without a provider value, the app estimates the hail tendency from Open-Meteo weather data and sends the site’s coordinates for that. No other site is sent.",
        "Switched off, no request is made. Such a site then shows “No zone, no weather service” and a neutral placeholder: treat its zone and EAL as missing, not as low. The free Open-Meteo interface is for non-commercial use only; with a customer API key the app uses Open-Meteo’s commercial interface, with the same method and the same values.",
      ],
      de: [
        "Für einen Standort ohne PLZ-Hagelzone und ohne Anbieterwert schätzt die App die Hagelneigung aus Wetterdaten von Open-Meteo und sendet dafür die Koordinaten des Standorts. Andere Standorte werden nicht gesendet.",
        "Ausgeschaltet gibt es keine Anfrage. Ein solcher Standort zeigt dann „Keine Zone, kein Wetterdienst“ und einen neutralen Platzhalter: Behandle Zone und EAL als fehlend, nicht als niedrig. Die kostenlose Open-Meteo-Schnittstelle ist nur für nicht-kommerzielle Nutzung freigegeben; mit einem API-Key für die Kunden-API nutzt die App die kommerzielle Schnittstelle von Open-Meteo, mit derselben Methode und denselben Werten.",
      ],
      fr: [
        "Pour un site sans zone de grêle par code postal et sans valeur de fournisseur, l’application estime la tendance à la grêle à partir des données météo d’Open-Meteo et envoie pour cela les coordonnées du site. Aucun autre site n’est envoyé.",
        "Désactivé, aucune requête n’est faite. Un tel site affiche alors « Pas de zone, pas de service météo » et une valeur neutre : considérez sa zone et son EAL comme manquantes, pas comme faibles. L’interface gratuite d’Open-Meteo est réservée à un usage non commercial ; avec une clé de l’API client, l’application utilise l’interface commerciale d’Open-Meteo, avec la même méthode et les mêmes valeurs.",
      ],
    },
    more: { page: "hail-model", label: { en: "Hail risk scoring", de: "Hagelrisiko-Bewertung", fr: "Évaluation du risque de grêle" } },
  },
  {
    id: "backup",
    title: { en: "Backup", de: "Datensicherung", fr: "Sauvegarde" },
    body: {
      en: [
        "“Create backup” writes your portfolios, settings, chats and the AI record book into one file you choose. The image cache is not included, and stored access keys stay readable only for you on this computer. “Restore backup” replaces the current data, keeps the previous database as a copy and restarts the app. For a new computer, see [moving to another computer](it-admin#move-to-another-computer).",
        "“Clear geocoding cache” removes the stored address lookups, which are otherwise kept for 30 days.",
      ],
      de: [
        "„Backup erstellen“ schreibt deine Portfolios, Einstellungen, Chats und das KI-Protokollbuch in eine Datei deiner Wahl. Der Bild-Cache ist nicht enthalten, und gespeicherte Zugangsschlüssel bleiben nur für dich auf diesem Computer lesbar. „Backup wiederherstellen“ ersetzt die aktuellen Daten, behält die bisherige Datenbank als Kopie und startet die App neu. Für einen neuen Computer siehe [Umzug auf einen anderen Computer](it-admin#move-to-another-computer).",
        "„Geocoding-Cache leeren“ entfernt die gespeicherten Adressabfragen, die sonst 30 Tage aufbewahrt werden.",
      ],
      fr: [
        "« Créer une sauvegarde » écrit vos portefeuilles, réglages, chats et le journal de l’IA dans un fichier de votre choix. Le cache d’images n’est pas inclus, et les clés d’accès enregistrées ne restent lisibles que pour vous sur cet ordinateur. « Restaurer une sauvegarde » remplace les données actuelles, conserve la base précédente en copie et redémarre l’application. Pour un nouvel ordinateur, voir [passer à un autre ordinateur](it-admin#move-to-another-computer).",
        "« Vider le cache de géocodage » supprime les recherches d’adresses enregistrées, conservées sinon pendant 30 jours.",
      ],
    },
    more: { page: "privacy", label: { en: "Privacy & data", de: "Datenschutz & Daten", fr: "Confidentialité & données" } },
  },
  {
    id: "app-support",
    title: { en: "App & support", de: "App & Support", fr: "Application et support" },
    body: {
      en: ["On the General tab. The update check asks the project’s releases at start-up and once a day; on Windows and macOS an update is downloaded and installed at the next restart; where a Mac app cannot replace itself, it opens the checked disk image and you drag it into your Applications folder. “Export diagnostics” writes a support file with versions, settings without keys, record counts and the recent log; it holds no portfolio, but the log can name sites you analyzed. “Delete all data” removes the database, backups, cache and logs and restarts the app; only the detection model is kept."],
      de: ["Im Tab Allgemein. Die Update-Prüfung fragt beim Start und einmal täglich die Releases des Projekts ab; unter Windows und macOS wird ein Update geladen und beim nächsten Neustart installiert; kann sich die App auf einem Mac nicht selbst ersetzen, öffnet sie das geprüfte Disk-Image und du ziehst sie in den Ordner „Programme“. „Diagnose exportieren“ schreibt eine Support-Datei mit Versionen, Einstellungen ohne Schlüssel, Datensatzzahlen und dem jüngsten Protokoll; sie enthält kein Portfolio, das Protokoll kann aber analysierte Standorte nennen. „Alle Daten löschen“ entfernt Datenbank, Backups, Cache und Protokolle und startet die App neu; nur das Erkennungsmodell bleibt."],
      fr: ["Dans l’onglet Général. La vérification des mises à jour interroge les versions du projet au démarrage puis une fois par jour ; sous Windows et macOS, la mise à jour est téléchargée et installée au prochain redémarrage ; si l’application ne peut pas se remplacer elle-même sur un Mac, elle ouvre l’image disque vérifiée et vous la glissez dans le dossier Applications. « Exporter le diagnostic » écrit un fichier de support avec versions, réglages sans clés, nombres d’enregistrements et journal récent ; il ne contient aucun portefeuille, mais le journal peut nommer des sites analysés. « Supprimer toutes les données » efface la base, les sauvegardes, le cache et les journaux, puis redémarre l’application ; seul le modèle de détection est conservé."],
    },
    more: { page: "it-admin", label: { en: "IT rollout and policy", de: "IT-Verteilung und Richtlinie", fr: "Déploiement et politique informatique" } },
  },
];

type Term = { id: string; term: Localized; text: Localized };

/** Sorted per language when rendered; ids are stable anchors. */
const GLOSSARY: Term[] = [
  { id: "api-key", term: { en: "API key (access key)", de: "API-Key (Zugangsschlüssel)", fr: "Clé API (clé d’accès)" }, text: {
    en: "A password that lets a program use your account with a service, such as an AI provider. Whoever has the key can use the account at your cost, so it is stored encrypted and never shown again.",
    de: "Ein Passwort, mit dem ein Programm dein Konto bei einem Dienst nutzt, etwa bei einem KI-Anbieter. Wer den Schlüssel hat, kann das Konto auf deine Kosten nutzen; deshalb wird er verschlüsselt gespeichert und nicht wieder angezeigt.",
    fr: "Un mot de passe qui permet à un programme d’utiliser votre compte chez un service, par exemple un fournisseur d’IA. Qui détient la clé peut utiliser le compte à vos frais ; elle est donc stockée chiffrée et jamais réaffichée." } },
  { id: "base-url", term: { en: "Base URL / proxy", de: "Base-URL / Proxy", fr: "URL de base / proxy" }, text: {
    en: "The address the app sends AI requests to. Empty means the provider’s official address. Companies sometimes route requests through their own server (a proxy) to log or filter them; then IT gives you its address.",
    de: "Die Adresse, an die die App KI-Anfragen schickt. Leer heißt: die offizielle Adresse des Anbieters. Firmen leiten Anfragen manchmal über einen eigenen Server (Proxy), um sie zu protokollieren oder zu filtern; dann nennt die IT dessen Adresse.",
    fr: "L’adresse à laquelle l’application envoie les requêtes IA. Vide signifie l’adresse officielle du fournisseur. Les entreprises font parfois passer les requêtes par leur propre serveur (proxy) pour les journaliser ou les filtrer ; le service informatique vous en donne alors l’adresse." } },
  { id: "decision-model", term: { en: "Decision model", de: "Decision-Modell", fr: "Modèle de décision" }, text: {
    en: "An AI model that answers a yes/no question with a probability (for example 85 % “yes”) instead of a sentence. The app uses it for the site questions.",
    de: "Ein KI-Modell, das eine Ja/Nein-Frage mit einer Wahrscheinlichkeit beantwortet (etwa 85 % „ja“) statt mit einem Satz. Die App nutzt es für die Standort-Fragen.",
    fr: "Un modèle d’IA qui répond à une question oui/non par une probabilité (par exemple 85 % « oui ») plutôt que par une phrase. L’application l’utilise pour les questions sur le site." } },
  { id: "detection-model", term: { en: "Detection model", de: "Erkennungsmodell", fr: "Modèle de détection" }, text: {
    en: "A small AI model that finds objects in images, here vehicles in aerial images. It runs on your computer and needs no AI provider.",
    de: "Ein kleines KI-Modell, das Objekte in Bildern findet, hier Fahrzeuge im Luftbild. Es läuft auf deinem Computer und braucht keinen KI-Anbieter.",
    fr: "Un petit modèle d’IA qui trouve des objets dans des images, ici les véhicules sur les images aériennes. Il fonctionne sur votre ordinateur et ne nécessite aucun fournisseur d’IA." } },
  { id: "eal", term: { en: "EAL (expected annual loss)", de: "EAL (erwarteter Jahresschaden)", fr: "EAL (perte annuelle attendue)" }, text: {
    en: "The hail damage to expect at a location on average per year: number of vehicles × damage rate of the postcode (λ) × mean loss per damaged vehicle. A screening estimate, not a price. [The formula](hail-model#expected-annual-loss)",
    de: "Der Hagelschaden, der an einem Standort im Mittel pro Jahr zu erwarten ist: Fahrzeugzahl × Schadenrate der Postleitzahl (λ) × mittlerer Schaden je beschädigtem Fahrzeug. Eine Screening-Schätzung, kein Preis. [Die Formel](hail-model#expected-annual-loss)",
    fr: "Les dommages de grêle attendus en moyenne par an sur un site : nombre de véhicules × taux de dommage du code postal (λ) × dommage moyen par véhicule endommagé. Une estimation de screening, pas un prix. [La formule](hail-model#expected-annual-loss)" } },
  { id: "esri", term: { en: "Esri World Imagery", de: "Esri World Imagery", fr: "Esri World Imagery" }, text: {
    en: "A worldwide image map by the company Esri. In Germany it shows official aerial images at some locations and satellite images (30–50 cm per pixel) at others.",
    de: "Eine weltweite Bildkarte der Firma Esri. In Deutschland zeigt sie an manchen Standorten amtliche Luftbilder, an anderen Satellitenbilder (30–50 cm pro Pixel).",
    fr: "Une carte d’images mondiale de la société Esri. En Allemagne, elle montre des images aériennes officielles à certains endroits et des images satellite (30–50 cm par pixel) à d’autres." } },
  { id: "hail-zone", term: { en: "Hail zone", de: "Hagelzone", fr: "Zone de grêle" }, text: {
    en: "A class from 1 (very low) to 6 (very high) for the regional hail hazard. The app reads it from its own postcode zoning model (as of 2024); it is not a GDV or tariff zone. Without a postcode zone it is estimated from weather data and marked “≈”.",
    de: "Eine Klasse von 1 (sehr gering) bis 6 (sehr hoch) für die regionale Hagelgefährdung. Die App liest sie aus ihrem eigenen PLZ-Zonierungsmodell (Stand 2024); sie ist keine GDV- oder Tarifzone. Ohne PLZ-Zone wird sie aus Wetterdaten geschätzt und mit „≈“ markiert.",
    fr: "Une classe de 1 (très faible) à 6 (très élevée) pour l’aléa grêle régional. L’application la lit dans son propre modèle de zonage par code postal (état 2024) ; ce n’est ni une zone GDV ni une zone tarifaire. Sans zone par code postal, elle est estimée à partir de données météo et marquée « ≈ »." } },
  { id: "llm", term: { en: "LLM (language model)", de: "LLM (Sprachmodell)", fr: "LLM (modèle de langage)" }, text: {
    en: "Large language model: an AI that understands and writes text, such as the model behind ChatGPT or Claude. Optional in this app.",
    de: "Large Language Model: eine KI, die Text versteht und schreibt, etwa das Modell hinter ChatGPT oder Claude. In dieser App optional.",
    fr: "Large language model : une IA qui comprend et écrit du texte, comme le modèle derrière ChatGPT ou Claude. Facultatif dans cette application." } },
  { id: "local-model", term: { en: "Local model / Ollama", de: "Lokales Modell / Ollama", fr: "Modèle local / Ollama" }, text: {
    en: "An AI model that runs on your own computer instead of at a provider. Ollama is a free program that downloads and runs such models. Nothing leaves the computer, but answers are slower.",
    de: "Ein KI-Modell, das auf deinem eigenen Computer läuft statt beim Anbieter. Ollama ist ein kostenloses Programm, das solche Modelle lädt und ausführt. Nichts verlässt den Computer, die Antworten dauern aber länger.",
    fr: "Un modèle d’IA qui fonctionne sur votre propre ordinateur plutôt que chez un fournisseur. Ollama est un programme gratuit qui télécharge et exécute de tels modèles. Rien ne quitte l’ordinateur, mais les réponses sont plus lentes." } },
  { id: "mcp", term: { en: "MCP (Model Context Protocol)", de: "MCP (Model Context Protocol)", fr: "MCP (Model Context Protocol)" }, text: {
    en: "An open standard through which AI assistants use tools and data of other programs. The app can use MCP servers in its chat and can itself be an MCP server for tools like Claude.",
    de: "Ein offener Standard, über den KI-Assistenten Werkzeuge und Daten anderer Programme nutzen. Die App kann im Chat MCP-Server nutzen und selbst MCP-Server für Werkzeuge wie Claude sein.",
    fr: "Un standard ouvert par lequel les assistants IA utilisent les outils et les données d’autres programmes. L’application peut utiliser des serveurs MCP dans son chat et être elle-même un serveur MCP pour des outils comme Claude." } },
  { id: "orthophoto", term: { en: "Orthophoto (official aerial image)", de: "Orthophoto (amtliches Luftbild)", fr: "Orthophoto (image aérienne officielle)" }, text: {
    en: "An aerial photo from a survey flight, corrected so that it is true to scale like a map. German states publish them at 10–20 cm per pixel and refly every few years, so an image is usually one to three years old.",
    de: "Ein Luftbild aus einem Bildflug, so entzerrt, dass es maßstabsgetreu wie eine Karte ist. Die Bundesländer veröffentlichen sie mit 10–20 cm pro Pixel und fliegen alle paar Jahre neu; ein Bild ist deshalb meist ein bis drei Jahre alt.",
    fr: "Une photo aérienne issue d’un vol, corrigée pour être à l’échelle comme une carte. Les Länder allemands les publient à 10–20 cm par pixel et refont un vol à quelques années d’intervalle ; une image a donc le plus souvent un à trois ans." } },
  { id: "openstreetmap", term: { en: "OpenStreetMap / Overpass", de: "OpenStreetMap / Overpass", fr: "OpenStreetMap / Overpass" }, text: {
    en: "OpenStreetMap is a free world map made by volunteers. Overpass is the service the app uses to ask it for buildings, areas and dealers.",
    de: "OpenStreetMap ist eine freie Weltkarte, die Freiwillige erstellen. Overpass ist der Dienst, über den die App dort Gebäude, Flächen und Händler abfragt.",
    fr: "OpenStreetMap est une carte libre du monde réalisée par des bénévoles. Overpass est le service par lequel l’application y demande bâtiments, surfaces et concessionnaires." } },
  { id: "resolution", term: { en: "Resolution (cm per pixel, GSD)", de: "Auflösung (cm pro Pixel, GSD)", fr: "Résolution (cm par pixel, GSD)" }, text: {
    en: "How much ground one image pixel covers. At 10 cm a car is about 45 × 18 pixels, at 50 cm only about 9 × 4. Vehicle counting needs 25 cm or finer.",
    de: "Wie viel Boden ein Bildpunkt abdeckt. Bei 10 cm ist ein Auto etwa 45 × 18 Pixel groß, bei 50 cm nur etwa 9 × 4. Die Fahrzeugzählung braucht 25 cm oder feiner.",
    fr: "La surface au sol couverte par un pixel. À 10 cm, une voiture fait environ 45 × 18 pixels, à 50 cm seulement 9 × 4 environ. Le comptage des véhicules demande 25 cm ou mieux." } },
  { id: "screening", term: { en: "Screening", de: "Screening", fr: "Screening" }, text: {
    en: "A quick first estimate to sort a portfolio, not an engineering, legal or insurance decision. All figures in the app are screening estimates.",
    de: "Eine schnelle erste Schätzung, um ein Portfolio zu sortieren, keine technische, rechtliche oder versicherungstechnische Entscheidung. Alle Zahlen in der App sind Screening-Schätzungen.",
    fr: "Une première estimation rapide pour trier un portefeuille, pas une décision technique, juridique ou d’assurance. Tous les chiffres de l’application sont des estimations de screening." } },
  { id: "token", term: { en: "Token", de: "Token", fr: "Jeton" }, text: {
    en: "A long random password for programs. Another program needs it to talk to the app; a new token makes the old one invalid.",
    de: "Ein langes, zufälliges Passwort für Programme. Ein anderes Programm braucht es, um mit der App zu sprechen; ein neues Token macht das alte ungültig.",
    fr: "Un long mot de passe aléatoire pour les programmes. Un autre programme en a besoin pour communiquer avec l’application ; un nouveau jeton invalide l’ancien." } },
  { id: "wms", term: { en: "WMS / XYZ (tile service)", de: "WMS / XYZ (Kacheldienst)", fr: "WMS / XYZ (service de tuiles)" }, text: {
    en: "Two common ways a server delivers map images in small squares (tiles). Your IT needs this to connect its own imagery service; underwriters do not.",
    de: "Zwei gängige Arten, wie ein Server Kartenbilder in kleinen Quadraten (Kacheln) liefert. Das braucht die IT, um einen eigenen Bilddienst anzubinden; Underwriter nicht.",
    fr: "Deux façons courantes dont un serveur fournit des images de carte en petits carrés (tuiles). Le service informatique en a besoin pour connecter son propre service d’imagerie ; pas les souscripteurs." } },
];

/**
 * Inline marks in the page texts: `code`, **bold** and links to another
 * docs page as [label](slug) or [label](slug#anchor).
 */
export function rich(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([a-z-]+(?:#[a-z0-9-]+)?\))/);
  if (parts.length === 1) return text;
  return parts.map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith("`")) return <Code key={i}>{part.slice(1, -1)}</Code>;
    if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    const [, label, slug, hash = ""] = /^\[(.+)\]\(([a-z-]+)(#.+)?\)$/.exec(part) ?? [];
    if (!isDocSlug(slug)) throw new Error(`Unknown docs page in link: ${part}`);
    return (
      <A key={i} href={sitePath("settings", slug, hash)}>
        {label}
      </A>
    );
  });
}

function SectionTable({ head, rows }: { head: string[]; rows: string[][] }): React.JSX.Element {
  return (
    <div className="mt-4 overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j} className="px-3 py-2 align-top">
                  {rich(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const GLOSSARY_WORKFLOW: Term[] = [
  { id: "accumulation", term: { en: "Accumulation", de: "Kumulation", fr: "Cumul" }, text: {
    en: "Sites that lie close together and can be hit by the same storm. Two sites belong together when they are at most 10 km apart (adjustable); neighbors chain, so an accumulation can be larger than that.",
    de: "Standorte, die nah beieinander liegen und vom selben Unwetter getroffen werden können. Zwei Standorte gehören zusammen, wenn sie höchstens 10 km auseinander liegen (einstellbar); Nachbarn verketten sich, eine Kumulation kann also größer sein.",
    fr: "Des sites proches les uns des autres, susceptibles d’être touchés par le même orage. Deux sites vont ensemble s’ils sont distants d’au plus 10 km (réglable) ; les voisins s’enchaînent, un cumul peut donc être plus étendu." } },
  { id: "calibration-status", term: { en: "Calibration status", de: "Kalibrierungsstatus", fr: "Statut de calibrage" }, text: {
    en: "Says where the hail frequency and loss values of the EAL come from: “Default values” (the app’s loss table), “Own values” (changed, not checked against loss data) or “Calibrated” (set against loss experience, with source and date).",
    de: "Sagt, woher die Werte für Hagelfrequenz und Schadenhöhe der EAL stammen: „Standardwerte“ (die Schadentabelle der App), „Eigene Werte“ (geändert, nicht an Schadendaten geprüft) oder „Kalibriert“ (an Schadenerfahrung ausgerichtet, mit Quelle und Datum).",
    fr: "Indique d’où viennent les valeurs de fréquence et de dommage de l’EAL : « Valeurs par défaut » (le tableau de sinistres de l’application), « Valeurs propres » (modifiées, non vérifiées sur des données de sinistres) ou « Calibré » (ajustées sur la sinistralité, avec source et date)." } },
  { id: "exposure", term: { en: "Exposure", de: "Exposure (Fahrzeugbestand)", fr: "Exposition" }, text: {
    en: "The value of the vehicles on a lot: counted vehicles × value per vehicle. While no count exists, the sum insured stands in.",
    de: "Der Wert der Fahrzeuge auf einem Gelände: gezählte Fahrzeuge × Wert je Fahrzeug. Solange es keine Zählung gibt, steht die Versicherungssumme dafür.",
    fr: "La valeur des véhicules sur un terrain : véhicules comptés × valeur par véhicule. Tant qu’il n’y a pas de comptage, la somme assurée en tient lieu." } },
  { id: "image-series", term: { en: "Image series", de: "Bildreihe", fr: "Série d’images" }, text: {
    en: "All archived aerial images of a site, with the vehicles counted on each. It shows how the stock varied; the risk figures keep the site’s own count.",
    de: "Alle archivierten Luftbilder eines Standorts mit den jeweils gezählten Fahrzeugen. Sie zeigt, wie der Bestand schwankte; die Risikozahlen behalten die eigene Zählung des Standorts.",
    fr: "Toutes les images aériennes archivées d’un site, avec les véhicules comptés sur chacune. Elle montre les variations du stock ; les chiffres de risque gardent le comptage propre au site." } },
  { id: "loss-scenario", term: { en: "Loss scenario", de: "Schadenszenario", fr: "Scénario de sinistre" }, text: {
    en: "The exposure of an accumulation × a fixed damage rate (15 % by default). A what-if figure, not a PML from a catastrophe model.",
    de: "Das Exposure einer Kumulation × ein fester Schadensatz (ab Werk 15 %). Eine Was-wäre-wenn-Zahl, kein PML aus einem Katastrophenmodell.",
    fr: "L’exposition d’un cumul × un taux de dommage fixe (15 % par défaut). Un chiffre hypothétique, pas un PML issu d’un modèle catastrophe." } },
  { id: "maximum-indemnity", term: { en: "Maximum indemnity and deductible", de: "Höchstentschädigung und Selbstbehalt", fr: "Indemnité maximale et franchise" }, text: {
    en: "Contract terms per site and loss event. The net figures subtract the deductible and stop at the maximum indemnity; the gross figures ignore both.",
    de: "Vertragsbedingungen je Standort und Schadenereignis. Die Nettozahlen ziehen den Selbstbehalt ab und enden bei der Höchstentschädigung; die Bruttozahlen lassen beides außer Acht.",
    fr: "Conditions du contrat par site et par sinistre. Les chiffres nets déduisent la franchise et s’arrêtent à l’indemnité maximale ; les chiffres bruts ignorent les deux." } },
  { id: "parcel", term: { en: "Parcel (ALKIS)", de: "Flurstück (ALKIS)", fr: "Parcelle (ALKIS)" }, text: {
    en: "A plot of land as recorded in the official German cadastre (ALKIS). The app builds lot boundaries from whole parcels of the states’ open cadastre services.",
    de: "Ein Grundstück, wie es das amtliche Liegenschaftskataster (ALKIS) führt. Die App setzt Grundstücksgrenzen aus ganzen Flurstücken der offenen Katasterdienste der Länder zusammen.",
    fr: "Un terrain tel qu’il figure au cadastre officiel allemand (ALKIS). L’application construit les limites de terrain à partir de parcelles entières des services cadastraux ouverts des Länder." } },
  { id: "review-status", term: { en: "Review status", de: "Prüfstatus", fr: "Statut d'examen" }, text: {
    en: "Your own decision per site for the file: Open, Write, With conditions or Decline. The app never sets or recommends it.",
    de: "Deine eigene Entscheidung je Standort für die Akte: Offen, Zeichnen, Mit Auflagen oder Ablehnen. Die App setzt und empfiehlt ihn nie.",
    fr: "Votre propre décision par site pour le dossier : Ouvert, Souscrire, Avec conditions ou Refuser. L’application ne le fixe ni ne le recommande jamais." } },
  { id: "sum-insured", term: { en: "Sum insured", de: "Versicherungssumme", fr: "Somme assurée" }, text: {
    en: "The value of the stock as declared in the contract. The app compares it with the counted exposure and uses it as exposure while no count exists.",
    de: "Der im Vertrag deklarierte Wert des Bestands. Die App vergleicht ihn mit dem gezählten Exposure und nutzt ihn als Exposure, solange es keine Zählung gibt.",
    fr: "La valeur du stock déclarée au contrat. L’application la compare à l’exposition comptée et l’utilise comme exposition tant qu’il n’y a pas de comptage." } },
];

const GLOSSARY_CALCULATION: Term[] = [
  { id: "damage-rate", term: { en: "Damage rate (scenario damage share)", de: "Schadensatz (Szenarioquote)", fr: "Taux de dommage (taux de scénario)" }, text: {
    en: "The share of the exposure that is lost in a scenario, 15 % by default for the loss scenario. An assumption, and not the frequency λ. [The four rates](parameters#portfolio-scenarios)",
    de: "Der Anteil des Exposures, der in einem Szenario verloren geht, beim Schadenszenario ab Werk 15 %. Eine Annahme und nicht die Häufigkeit λ. [Die vier Sätze](parameters#portfolio-scenarios)",
    fr: "La part de l’exposition perdue dans un scénario, 15 % par défaut pour le scénario de sinistre. Une hypothèse, à ne pas confondre avec la fréquence λ. [Les quatre taux](parameters#portfolio-scenarios)" } },
  { id: "hail-score", term: { en: "Hail score and hazard level", de: "Hagel-Score und Gefährdungsstufe", fr: "Score grêle et niveau d’aléa" }, text: {
    en: "Two other ways to state the hail zone: the score from 0 to 100, the level in words from very low to very high. Neither is a tariff class, and neither gives a loss in euros. [Hail zone](hail-model#hail-zone)",
    de: "Zwei andere Schreibweisen der Hagelzone: der Score von 0 bis 100, die Stufe in Worten von sehr gering bis sehr hoch. Beide sind keine Tarifklasse und kein Schaden in Euro. [Hagelzone](hail-model#hail-zone)",
    fr: "Deux autres façons d’exprimer la zone de grêle : le score de 0 à 100, le niveau en mots de très faible à très élevé. Ni l’un ni l’autre n’est une classe tarifaire ou un sinistre en euros. [Zone de grêle](hail-model#hail-zone)" } },
  { id: "rank", term: { en: "Rank", de: "Rang", fr: "Rang" }, text: {
    en: "The place of a site by hail EAL among the sites that have one. Rank 1 has the highest expected loss; it is not a grade. [In the site detail](site-detail#overview)",
    de: "Der Platz eines Standorts nach Hagel-EAL unter allen Standorten, die eine haben. Rang 1 hat den höchsten erwarteten Schaden; er ist keine Note. [Im Standortdetail](site-detail#overview)",
    fr: "La place d’un site selon l’EAL grêle parmi les sites qui en ont une. Le rang 1 a la perte attendue la plus élevée ; ce n’est pas une note. [Dans le détail du site](site-detail#overview)" } },
  { id: "parking-capacity", term: { en: "Parking capacity", de: "Stellplatzkapazität", fr: "Capacité de stationnement" }, text: {
    en: "How many vehicles a lot has room for: lot area ÷ 25 m² (adjustable). A rough check of the count, not the underwriting capacity. [Parameter](parameters#exposure)",
    de: "Wie viele Fahrzeuge auf ein Gelände passen: Grundstücksfläche ÷ 25 m² (einstellbar). Eine grobe Kontrolle der Zählung, nicht die Zeichnungskapazität. [Parameter](parameters#exposure)",
    fr: "Combien de véhicules tiennent sur un terrain : surface ÷ 25 m² (réglable). Un contrôle grossier du comptage, pas la capacité de souscription. [Paramètre](parameters#exposure)" } },
  { id: "median", term: { en: "Median", de: "Median", fr: "Médiane" }, text: {
    en: "The middle value: half of the counts are higher, half lower. One unusual image barely moves it, unlike the mean. [Stock over time](stock-over-time#figures)",
    de: "Der mittlere Wert: Die Hälfte der Zählungen liegt darüber, die Hälfte darunter. Ein ungewöhnliches Bild verschiebt ihn kaum, anders als den Mittelwert. [Bestand über die Zeit](stock-over-time#figures)",
    fr: "La valeur du milieu : la moitié des comptages est plus haute, l’autre plus basse. Une image inhabituelle la déplace à peine, contrairement à la moyenne. [Stock dans le temps](stock-over-time#figures)" } },
  { id: "lambda", term: { en: "λ (lambda, damage frequency)", de: "λ (Lambda, Schadenhäufigkeit)", fr: "λ (lambda, fréquence de dommage)" }, text: {
    en: "How many hail damages one vehicle has per year, as an average of its postcode. 0.002356 is about 2.4 damages per 1,000 vehicles and year. It is not a rate for dealer lots. [What λ says](traceability#what-lambda-means)",
    de: "Wie viele Hagelschäden ein Fahrzeug pro Jahr hat, als Durchschnitt seiner Postleitzahl. 0,002356 sind rund 2,4 Schäden je 1.000 Fahrzeuge und Jahr. Es ist keine Rate für Händlergelände. [Was λ sagt](traceability#what-lambda-means)",
    fr: "Combien de dommages de grêle un véhicule subit par an, en moyenne dans son code postal. 0,002356 correspond à environ 2,4 dommages pour 1 000 véhicules par an. Ce n’est pas un taux pour les parcs de concessionnaires. [Ce que dit λ](traceability#what-lambda-means)" } },
  { id: "pml", term: { en: "PML (probable maximum loss)", de: "PML (wahrscheinlicher Höchstschaden)", fr: "PML (sinistre maximal probable)" }, text: {
    en: "The loss that is not exceeded with a stated probability, usually from a catastrophe model. This app calculates none. Its loss scenario is a fixed percentage and no substitute. [PML fields](parameters#pml)",
    de: "Der Schaden, der mit einer angegebenen Wahrscheinlichkeit nicht überschritten wird, meist aus einem Katastrophenmodell. Diese App berechnet keinen. Ihr Schadenszenario ist ein fester Prozentsatz und kein Ersatz. [PML-Felder](parameters#pml)",
    fr: "Le sinistre qui n’est pas dépassé avec une probabilité donnée, généralement issu d’un modèle catastrophe. Cette application n’en calcule pas. Son scénario de sinistre est un pourcentage fixe et ne le remplace pas. [Champs PML](parameters#pml)" } },
  { id: "return-period", term: { en: "Return period", de: "Wiederkehrperiode", fr: "Période de retour" }, text: {
    en: "The average time between two events of at least a given size, for example a 100-year event. The app states none, and it cannot be derived from λ.",
    de: "Der mittlere Abstand zwischen zwei Ereignissen mindestens einer bestimmten Größe, etwa ein 100-jährliches Ereignis. Die App nennt keine, und aus λ lässt sie sich nicht ableiten.",
    fr: "Le temps moyen entre deux événements d’au moins une taille donnée, par exemple un événement centennal. L’application n’en indique pas, et on ne peut pas la déduire de λ." } },
  { id: "severity", term: { en: "Severity (mean loss per vehicle, S)", de: "Schadenhöhe (Schaden je Fahrzeug, S)", fr: "Dommage par véhicule (S)" }, text: {
    en: "What a damaged vehicle costs on average, in three classes: small, medium and large. p is the share of each class. Specialists also speak of vulnerability. [In the calculation](traceability#worked-example)",
    de: "Was ein beschädigtes Fahrzeug im Mittel kostet, in drei Klassen: klein, mittel und groß. p ist der Anteil jeder Klasse. Fachleute sprechen auch von Vulnerabilität. [In der Rechnung](traceability#worked-example)",
    fr: "Ce que coûte en moyenne un véhicule endommagé, en trois classes : petit, moyen et grand. p est la part de chaque classe. Les spécialistes parlent aussi de vulnérabilité. [Dans le calcul](traceability#worked-example)" } },
  { id: "severity-cap", term: { en: "Severity cap", de: "Schadenbegrenzung auf den Fahrzeugwert", fr: "Plafonnement à la valeur du véhicule" }, text: {
    en: "A damage never counts for more than the vehicle is worth. With the defaults this matters only below €13,991 per vehicle. [Effect of the vehicle value](traceability#vehicle-value)",
    de: "Ein Schaden zählt nie mehr, als das Fahrzeug wert ist. Mit den Vorgaben spielt das nur unter 13.991 € je Fahrzeug eine Rolle. [Wirkung des Fahrzeugwerts](traceability#vehicle-value)",
    fr: "Un dommage ne compte jamais plus que la valeur du véhicule. Avec les valeurs par défaut, cela ne joue que sous 13 991 € par véhicule. [Effet de la valeur](traceability#vehicle-value)" } },
  { id: "price-level", term: { en: "Price level", de: "Preisstand", fr: "Niveau de prix" }, text: {
    en: "The year whose repair prices an amount stands for. The default losses per vehicle are at 2025 prices; the app does not adjust them for inflation.",
    de: "Das Jahr, dessen Reparaturpreise ein Betrag abbildet. Die vorgegebenen Schäden je Fahrzeug haben den Preisstand 2025; die App rechnet keine Teuerung ein.",
    fr: "L’année dont un montant reflète les prix de réparation. Les dommages par défaut sont aux prix de 2025 ; l’application ne les ajuste pas à l’inflation." } },
  { id: "gross-net", term: { en: "Gross and net", de: "Brutto und netto", fr: "Brut et net" }, text: {
    en: "Gross is the loss before contract terms. Net is after the deductible and at most the maximum indemnity. Only amounts in euros are applied, not a deductible stated as text. [Net figures](hail-model#net)",
    de: "Brutto ist der Schaden vor den Vertragsbedingungen. Netto ist nach Selbstbehalt und höchstens die Höchstentschädigung. Berücksichtigt werden nur Beträge in Euro, kein Selbstbehalt als Text. [Nettozahlen](hail-model#net)",
    fr: "Le brut est le sinistre avant les conditions du contrat. Le net est après franchise et au plus égal à l’indemnité maximale. Seuls les montants en euros sont pris en compte, pas une franchise indiquée en texte. [Chiffres nets](hail-model#net)" } },
  { id: "chaining", term: { en: "Chaining", de: "Verkettung", fr: "Chaînage" }, text: {
    en: "Two sites that are far apart belong to one accumulation when sites between them form a chain of neighbors. [Example](hail-scenarios#accumulation-example)",
    de: "Zwei weit entfernte Standorte gehören zu einer Kumulation, wenn Standorte dazwischen eine Kette von Nachbarn bilden. [Beispiel](hail-scenarios#accumulation-example)",
    fr: "Deux sites éloignés appartiennent à un même cumul si des sites intermédiaires forment une chaîne de voisins. [Exemple](hail-scenarios#accumulation-example)" } },
  { id: "capacity", term: { en: "Underwriting capacity", de: "Zeichnungskapazität", fr: "Capacité de souscription" }, text: {
    en: "The exposure you are willing to hold per accumulation or hail zone. You set it; the app shows how much is used. [Worked example](hail-scenarios#capacity)",
    de: "Das Exposure, das ihr je Kumulation oder Hagelzone tragen wollt. Du legst sie fest; die App zeigt, wie viel belegt ist. [Rechenbeispiel](hail-scenarios#capacity)",
    fr: "L’exposition que vous acceptez de porter par cumul ou par zone de grêle. Vous la fixez ; l’application montre la part utilisée. [Exemple calculé](hail-scenarios#capacity)" } },
  { id: "declined", term: { en: "Declined site", de: "Abgelehnter Standort", fr: "Site refusé" }, text: {
    en: "A site with the review status “Decline”. It stays in lists and exports but counts in no portfolio sum, accumulation or capacity. Storms, a drawn corridor, the bars of the hail-zone chart and the as-if history still count it. [What counts where](dashboard#what-counts)",
    de: "Ein Standort mit dem Prüfstatus „Ablehnen“. Er bleibt in Listen und Exporten, zählt aber in keiner Portfoliosumme, Kumulation oder Kapazität. Unwetter, ein gezeichneter Korridor, die Balken der Hagelzonen-Verteilung und die As-if-Historie zählen ihn weiter mit. [Was wo mitzählt](dashboard#what-counts)",
    fr: "Un site au statut « Refuser ». Il reste dans les listes et les exports, mais ne compte dans aucun total du portefeuille, cumul ou capacité. Les orages, un couloir dessiné, les barres de la répartition par zone et l’historique as-if le comptent toujours. [Ce qui compte où](dashboard#what-counts)" } },
  { id: "new-business", term: { en: "Existing and new business", de: "Bestands- und Neugeschäft", fr: "Portefeuille existant et affaires nouvelles" }, text: {
    en: "Existing business is already insured, new business is on offer. Both count in accumulations and capacity; a hail scenario counts new business only when you include it. [Scenarios](hail-scenarios#scenarios)",
    de: "Bestandsgeschäft ist schon versichert, Neugeschäft liegt als Angebot vor. Beide zählen in Kumulationen und Kapazität; ein Hagel-Szenario zählt Neugeschäft nur, wenn du es einbeziehst. [Szenarien](hail-scenarios#scenarios)",
    fr: "Le portefeuille existant est déjà assuré, les affaires nouvelles sont à l’étude. Les deux comptent dans les cumuls et la capacité ; un scénario de grêle ne compte les affaires nouvelles que si vous les incluez. [Scénarios](hail-scenarios#scenarios)" } },
  { id: "review-point", term: { en: "Review note and review item", de: "Prüfhinweis und Prüfpunkt", fr: "Point à vérifier et motif de vérification" }, text: {
    en: "A review note comes from a fixed portfolio rule, stands on the dashboard and goes away with its cause. A review item is an open question at one site, such as an uncertain boundary, and you close it in the review queue. [Rules of the notes](dashboard#review-notes)",
    de: "Ein Prüfhinweis folgt einer festen Portfolioregel, steht im Dashboard und verschwindet mit seiner Ursache. Ein Prüfpunkt ist eine offene Frage an einem Standort, etwa eine unsichere Grenze; du schließt ihn in der Prüfliste. [Regeln der Hinweise](dashboard#review-notes)",
    fr: "Un point à vérifier suit une règle fixe du portefeuille, figure dans le tableau de bord et disparaît avec sa cause. Un motif de vérification est une question ouverte sur un site, par exemple une limite incertaine ; vous le clôturez dans la file de vérification. [Règles des points](dashboard#review-notes)" } },
  { id: "review-queue", term: { en: "Review queue", de: "Prüfliste", fr: "File de vérification" }, text: {
    en: "The list of sites with open review items, highest hail EAL first. “Review (n)” opens it. [How it works](review#queue)",
    de: "Die Liste der Standorte mit offenen Prüfpunkten, die höchste Hagel-EAL zuerst. „Prüfen (n)“ öffnet sie. [So funktioniert sie](review#queue)",
    fr: "La liste des sites avec des motifs ouverts, l’EAL grêle la plus élevée en premier. « Vérifier (n) » l’ouvre. [Fonctionnement](review#queue)" } },
  { id: "underwriting-note", term: { en: "Underwriting note", de: "Underwriting-Notiz", fr: "Note de souscription" }, text: {
    en: "Your own free text at a site, under “Contract & notes”. It never goes to an AI provider and enters an export only when you include notes. [Scope and notes](reports#scope)",
    de: "Dein eigener Freitext an einem Standort, unter „Vertrag & Notizen“. Er geht nie an einen KI-Anbieter und steht nur in einem Export, wenn du Notizen aufnimmst. [Umfang und Notizen](reports#scope)",
    fr: "Votre texte libre sur un site, sous « Contrat & notes ». Il n’est jamais envoyé à un fournisseur d’IA et ne figure dans un export que si vous incluez les notes. [Étendue et notes](reports#scope)" } },
  { id: "dropped-site", term: { en: "Dropped site (departure)", de: "Weggefallener Standort (Abgang)", fr: "Site sorti (départ)" }, text: {
    en: "A site in the portfolio that the renewal file no longer names. It stays and counts until you remove it. Not the same as a declined site. [Renewal](reports#renewal)",
    de: "Ein Standort im Portfolio, den die Erneuerungsdatei nicht mehr nennt. Er bleibt und zählt mit, bis du ihn entfernst. Nicht dasselbe wie ein abgelehnter Standort. [Erneuerung](reports#renewal)",
    fr: "Un site du portefeuille que le fichier de renouvellement ne cite plus. Il reste et compte tant que vous ne le supprimez pas. À ne pas confondre avec un site refusé. [Renouvellement](reports#renewal)" } },
  { id: "sub-portfolio", term: { en: "Sub-portfolio", de: "Teilportfolio", fr: "Sous-portefeuille" }, text: {
    en: "A name from your import file that groups sites, for example by region. You can filter by it; it changes no figure. [Filters](dashboard#filters)",
    de: "Ein Name aus deiner Importdatei, der Standorte zusammenfasst, etwa nach Region. Du kannst danach filtern; er ändert keine Zahl. [Filter](dashboard#filters)",
    fr: "Un nom issu de votre fichier d’import qui regroupe des sites, par exemple par région. Vous pouvez filtrer selon lui ; il ne change aucun chiffre. [Filtres](dashboard#filters)" } },
  { id: "hail-protection", term: { en: "Hail protection", de: "Hagelschutz", fr: "Protection grêle" }, text: {
    en: "Hail nets, canopies or halls over the vehicles. You record it as an answer to a site question or in the import. It lowers neither the EAL nor a scenario. [Site questions](settings#site-questions)",
    de: "Hagelnetze, Überdachungen oder Hallen über den Fahrzeugen. Du hältst ihn als Antwort auf eine Standort-Frage oder im Import fest. Er senkt weder die EAL noch ein Szenario. [Standort-Fragen](settings#site-questions)",
    fr: "Filets, auvents ou halls au-dessus des véhicules. Vous l’indiquez en réponse à une question sur le site ou dans l’import. Elle ne réduit ni l’EAL ni un scénario. [Questions sur le site](settings#site-questions)" } },
  { id: "reinsurance-threshold", term: { en: "Reinsurance threshold", de: "Rückversicherungs-Schwelle", fr: "Seuil de réassurance" }, text: {
    en: "The exposure above which the app asks you to check an accumulation for reinsurance, €50 million by default. It is also the capacity of each accumulation. It knows nothing of your treaties. [Set it](parameters#portfolio-scenarios)",
    de: "Das Exposure, ab dem die App dich bittet, für eine Kumulation den Rückversicherungsbedarf zu prüfen, ab Werk 50 Mio. €. Sie ist zugleich die Kapazität jeder Kumulation. Eure Verträge kennt sie nicht. [Einstellen](parameters#portfolio-scenarios)",
    fr: "L’exposition à partir de laquelle l’application vous demande de vérifier le besoin de réassurance d’un cumul, 50 millions d’euros par défaut. C’est aussi la capacité de chaque cumul. Il ne tient pas compte de vos traités. [Le régler](parameters#portfolio-scenarios)" } },
  { id: "snapshot", term: { en: "Snapshot", de: "Stand (gespeicherter)", fr: "État enregistré" }, text: {
    en: "A stored copy of the portfolio’s figures at one moment, made with “Save snapshot”. You can compare the portfolio with it later. [Compare](reports#compare)",
    de: "Eine gespeicherte Kopie der Portfoliozahlen zu einem Zeitpunkt, angelegt mit „Stand speichern“. Damit lässt sich das Portfolio später vergleichen. [Vergleichen](reports#compare)",
    fr: "Une copie des chiffres du portefeuille à un moment donné, créée avec « Enregistrer l’état ». Vous pouvez ensuite y comparer le portefeuille. [Comparer](reports#compare)" } },
  { id: "template", term: { en: "Parameter template", de: "Parametervorlage", fr: "Modèle de paramètres" }, text: {
    en: "A stored set of parameters that you can apply to another portfolio. [Templates](parameters#templates)",
    de: "Ein gespeicherter Satz Parameter, den du auf ein anderes Portfolio anwenden kannst. [Vorlagen](parameters#templates)",
    fr: "Un jeu de paramètres enregistré que vous pouvez appliquer à un autre portefeuille. [Modèles](parameters#templates)" } },
  { id: "parameter-id", term: { en: "Parameter ID", de: "Parameter-ID", fr: "ID des paramètres" }, text: {
    en: "A short code for the set of assumptions behind a result, such as `p1-1cv4zwm`. Same code and same risk model: same assumptions. [Versions](traceability#version-trail)",
    de: "Ein kurzer Code für den Satz Annahmen hinter einem Ergebnis, etwa `p1-1cv4zwm`. Gleicher Code und gleiches Risikomodell: gleiche Annahmen. [Versionen](traceability#version-trail)",
    fr: "Un code court pour le jeu d’hypothèses d’un résultat, par exemple `p1-1cv4zwm`. Même code et même modèle de risque : mêmes hypothèses. [Versions](traceability#version-trail)" } },
  { id: "storm-track", term: { en: "Storm track and reach", de: "Zugbahn und Wirkradius", fr: "Trajectoire et portée" }, text: {
    en: "The path a hail storm takes across the map. A site counts as hit when the storm passes within the reach, 1 km by default. [Scenarios](hail-scenarios#scenarios)",
    de: "Der Weg, den ein Hagelunwetter über die Karte nimmt. Ein Standort gilt als getroffen, wenn das Unwetter innerhalb des Wirkradius vorbeizieht, ab Werk 1 km. [Szenarien](hail-scenarios#scenarios)",
    fr: "Le chemin d’un orage de grêle sur la carte. Un site est touché lorsque l’orage passe dans sa portée, 1 km par défaut. [Scénarios](hail-scenarios#scenarios)" } },
  { id: "catastrophe-model", term: { en: "Catastrophe model", de: "Katastrophenmodell", fr: "Modèle catastrophe" }, text: {
    en: "Software that simulates many years of possible events and derives a distribution of losses. This app is not one: it calculates an annual average and single what-if events.",
    de: "Software, die viele Jahre möglicher Ereignisse simuliert und daraus eine Verteilung der Schäden ableitet. Diese App ist keines: Sie rechnet einen Jahresdurchschnitt und einzelne Was-wäre-wenn-Ereignisse.",
    fr: "Un logiciel qui simule de nombreuses années d’événements possibles et en tire une distribution des sinistres. Cette application n’en est pas un : elle calcule une moyenne annuelle et des événements hypothétiques isolés." } },
  { id: "confidence", term: { en: "Confidence", de: "Konfidenz und Sicherheit", fr: "Confiance" }, text: {
    en: "A rating of the data from 0 to 100 %, not a probability. There are two: one for the lot boundary and one for the whole result, called “Risk model confidence” in the site detail. [Result confidence](traceability#confidence)",
    de: "Eine Bewertung der Daten von 0 bis 100 %, keine Wahrscheinlichkeit. Es gibt zwei: die Sicherheit der Grundstücksgrenze und die Konfidenz des Ergebnisses, im Standortdetail „Sicherheit des Risikomodells“ genannt. [Konfidenz Ergebnis](traceability#confidence)",
    fr: "Une évaluation des données de 0 à 100 %, pas une probabilité. Il y en a deux : celle de la limite du terrain et celle du résultat entier, appelée « Confiance du modèle de risque » dans le détail du site. [Confiance résultat](traceability#confidence)" } },
  { id: "fallback", term: { en: "Fallback", de: "Ersatzverfahren, Rückfallquelle", fr: "Méthode ou source de repli" }, text: {
    en: "A substitute the app uses when the preferred source has no answer, for example a circle in place of a parcel. The result is marked. [Markers](traceability#markers)",
    de: "Ein Ersatz, den die App nimmt, wenn die bevorzugte Quelle keine Antwort hat, etwa ein Kreis statt eines Flurstücks. Das Ergebnis ist gekennzeichnet. [Kennzeichen](traceability#markers)",
    fr: "Un substitut utilisé lorsque la source préférée n’a pas de réponse, par exemple un cercle au lieu d’une parcelle. Le résultat est signalé. [Mentions](traceability#markers)" } },
  { id: "provisional", term: { en: "Provisional", de: "Vorläufig", fr: "Provisoire" }, text: {
    en: "Marks totals while sites are not analyzed or have no vehicle count. The figure can still change. [All markers](traceability#markers)",
    de: "Kennzeichnet Summen, solange Standorte nicht analysiert sind oder keine Fahrzeugzahl haben. Die Zahl kann sich noch ändern. [Alle Kennzeichen](traceability#markers)",
    fr: "Signale les totaux tant que des sites ne sont pas analysés ou n’ont pas de nombre de véhicules. Le chiffre peut encore changer. [Toutes les mentions](traceability#markers)" } },
  { id: "average-error", term: { en: "Average error (mean absolute error)", de: "Mittlere Abweichung", fr: "Écart moyen (erreur absolue moyenne)" }, text: {
    en: "By how many vehicles a count is off on average, whether too high or too low. [Accuracy](detection-model#accuracy)",
    de: "Um wie viele Fahrzeuge eine Zählung im Mittel danebenliegt, egal ob zu hoch oder zu niedrig. [Genauigkeit](detection-model#accuracy)",
    fr: "De combien de véhicules un comptage s’écarte en moyenne, en plus ou en moins. [Précision](detection-model#accuracy)" } },
  { id: "bias", term: { en: "Bias", de: "Systematische Abweichung (Bias)", fr: "Biais" }, text: {
    en: "Whether counts are too high or too low in total. Errors in both directions cancel out here, so a small bias does not mean that every site is right.",
    de: "Ob Zählungen in der Summe zu hoch oder zu niedrig sind. Fehler in beide Richtungen heben sich hier auf; eine kleine Abweichung heißt also nicht, dass jeder Standort stimmt.",
    fr: "Si les comptages sont au total trop hauts ou trop bas. Les erreurs dans les deux sens s’y compensent ; un faible biais ne signifie donc pas que chaque site est juste." } },
  { id: "threshold", term: { en: "Detection threshold", de: "Erkennungsschwelle", fr: "Seuil de détection" }, text: {
    en: "The score above which the model’s find counts as a vehicle. Leave it at the default. [Why](detection-model#threshold)",
    de: "Der Wert, ab dem ein Fund des Modells als Fahrzeug zählt. Lass die Vorgabe stehen. [Warum](detection-model#threshold)",
    fr: "La note à partir de laquelle un objet trouvé par le modèle compte comme véhicule. Gardez la valeur par défaut. [Pourquoi](detection-model#threshold)" } },
  { id: "onnx", term: { en: "ONNX", de: "ONNX", fr: "ONNX" }, text: {
    en: "A file format for AI models. The detection model comes as an ONNX file, and so must a model of your own.",
    de: "Ein Dateiformat für KI-Modelle. Das Erkennungsmodell liegt als ONNX-Datei vor, und ein eigenes Modell muss es auch.",
    fr: "Un format de fichier pour modèles d’IA. Le modèle de détection est un fichier ONNX, et votre propre modèle doit l’être aussi." } },
  { id: "obb", term: { en: "OBB (rotated box)", de: "OBB (gedrehter Rahmen)", fr: "OBB (cadre orienté)" }, text: {
    en: "Oriented bounding box: a frame turned to follow the vehicle. It lets the model separate vehicles parked closely at an angle.",
    de: "Oriented Bounding Box: ein Rahmen, der sich mit dem Fahrzeug dreht. So trennt das Modell auch schräg und eng geparkte Fahrzeuge.",
    fr: "Oriented bounding box : un cadre tourné selon le véhicule. Le modèle sépare ainsi des véhicules garés serrés et en biais." } },
  { id: "capture-date", term: { en: "Image date", de: "Bilddatum", fr: "Date de l’image" }, text: {
    en: "The day the aerial image was taken. The count shows the stock of that day, not of today. [Imagery](imagery)",
    de: "Der Tag, an dem das Luftbild aufgenommen wurde. Die Zählung zeigt den Bestand dieses Tages, nicht den heutigen. [Luftbilder](imagery)",
    fr: "Le jour où l’image aérienne a été prise. Le comptage montre le stock de ce jour-là, pas celui d’aujourd’hui. [Imagerie](imagery)" } },
  { id: "declared-vehicles", term: { en: "Declared vehicles", de: "Gemeldete Fahrzeuge", fr: "Véhicules déclarés" }, text: {
    en: "The number of vehicles the customer stated. The app compares it with the count and calculates nothing from it.",
    de: "Die Fahrzeugzahl, die der Kunde angegeben hat. Die App vergleicht sie mit der Zählung und rechnet sonst nicht damit.",
    fr: "Le nombre de véhicules indiqué par le client. L’application le compare au comptage et ne calcule rien d’autre avec." } },
  { id: "drm-file", term: { en: "Portfolio file (.drm)", de: "Portfolio-Datei (.drm)", fr: "Fichier portefeuille (.drm)" }, text: {
    en: "One portfolio in a file, for a colleague who uses the app. It is not a backup of the whole app. [Exports](reports#exports)",
    de: "Ein Portfolio in einer Datei, für Kolleginnen und Kollegen mit der App. Es ist kein Backup der ganzen App. [Exporte](reports#exports)",
    fr: "Un portefeuille dans un fichier, pour un ou une collègue qui utilise l’application. Ce n’est pas une sauvegarde de toute l’application. [Exports](reports#exports)" } },
];

const MORE: Localized = { en: "More:", de: "Mehr:", fr: "Plus :" };

export function Sections({ sections, lang }: { sections: Section[]; lang: Lang }): React.JSX.Element {
  return (
    <>
      {sections.map((s) => (
        <section key={s.id}>
          <H2 id={s.id}>{s.title[lang]}</H2>
          {s.body[lang].map((text, i) => (
            <Fragment key={i}>
              <p className={i > 0 ? "text-muted-foreground mt-4" : "mt-4"}>{rich(text)}</p>
              {i === 0 && s.figure && <DocsFigure {...s.figure} />}
            </Fragment>
          ))}
          {s.list && (
            <ul className="text-muted-foreground mt-4 list-disc space-y-1 pl-5">
              {s.list[lang].map((item, i) => (
                <li key={i}>{rich(item)}</li>
              ))}
            </ul>
          )}
          {s.table && <SectionTable head={s.table.head[lang]} rows={s.table.rows[lang]} />}
          {s.after?.[lang].map((text, i) => (
            <p key={i} className="text-muted-foreground mt-4">
              {rich(text)}
            </p>
          ))}
          {s.more && (
            <p className="mt-4 text-sm">
              {MORE[lang]} <A href={sitePath("settings", s.more.page)}>{s.more.label[lang]}</A>
            </p>
          )}
        </section>
      ))}
    </>
  );
}

/** A page made of sections only, with an optional opening paragraph. */
export function sectionsPage(sections: Section[], intro?: Localized): Localized<React.ReactNode> {
  const page = (lang: Lang): React.ReactNode => (
    <>
      {intro && <p>{rich(intro[lang])}</p>}
      <Sections sections={sections} lang={lang} />
    </>
  );
  return { en: page("en"), de: page("de"), fr: page("fr") };
}

function settingsPage(lang: Lang): React.ReactNode {
  return (
    <>
      <p>{SETTINGS_INTRO[lang]}</p>
      <p className="text-muted-foreground">{SETTINGS_TABS[lang]}</p>
      <Sections sections={SETTINGS} lang={lang} />
    </>
  );
}

const GLOSSARY_INTRO: Localized = {
  en: "Terms from the app and this documentation, in alphabetical order. Links lead to the page that explains more.",
  de: "Begriffe aus der App und dieser Dokumentation, alphabetisch sortiert. Links führen zur Seite, die mehr erklärt.",
  fr: "Les termes de l’application et de cette documentation, par ordre alphabétique. Les liens mènent à la page qui en dit plus.",
};

function glossaryPage(lang: Lang): React.ReactNode {
  const terms = [...GLOSSARY, ...GLOSSARY_WORKFLOW, ...GLOSSARY_CALCULATION].sort((a, b) => a.term[lang].localeCompare(b.term[lang], lang));
  return (
    <>
      <p>{GLOSSARY_INTRO[lang]}</p>
      <dl className="divide-y rounded-lg border">
        {terms.map((t) => (
          <div key={t.id} id={t.id} className="scroll-mt-20 px-4 py-3">
            <dt className="font-medium">{t.term[lang]}</dt>
            <dd className="text-muted-foreground mt-1 text-sm">{rich(t.text[lang])}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export const SETTINGS_PAGE: Localized<React.ReactNode> = {
  en: settingsPage("en"),
  de: settingsPage("de"),
  fr: settingsPage("fr"),
};

export const GLOSSARY_PAGE: Localized<React.ReactNode> = {
  en: glossaryPage("en"),
  de: glossaryPage("de"),
  fr: glossaryPage("fr"),
};

const DETECTION: Section[] = [
  {
    id: "how-it-counts",
    title: { en: "How it counts", de: "So zählt es", fr: "Comment il compte" },
    body: {
      en: [
        "The app fetches the aerial image of the lot, brings it to 10 cm per pixel, cuts it into overlapping windows and lets the detection model mark every vehicle. Vehicles counted twice at window edges are merged, “vehicles” on building roofs (often solar panels) removed and vehicles outside the lot boundary dropped. The roofs come from OpenStreetMap, the nationwide official building map and the state’s cadastre; car parks and parking decks are never masked.",
        "The recommended model is Dealer Vehicles OBB 2026-12-22.2 (YOLO11s-OBB, about 39 MB, AGPL-3.0), trained on German state orthophotos of dealership lots and published on Hugging Face (JanisKre/dealer-vehicles-obb). It runs on your computer; no image is sent anywhere for counting. In Settings → Data sources → “Vehicle detection” you can choose YOLO26s OBB, a general aerial model, or load your own model instead. On the same 60 test sites the recommended model was off by 5.2 vehicles per site on average, YOLO26s by 21.0.",
        "The app loads a model only if the file matches its checksum. Your own model, for example one from the training studio, marks every count as “Own model, not verified”.",
      ],
      de: [
        "Die App holt das Luftbild des Grundstücks, bringt es auf 10 cm pro Pixel, teilt es in überlappende Ausschnitte und lässt das Erkennungsmodell jedes Fahrzeug markieren. Doppelt gezählte Fahrzeuge an Ausschnitträndern werden zusammengeführt, „Fahrzeuge“ auf Gebäudedächern (oft Solarmodule) entfernt und Fahrzeuge außerhalb der Grundstücksgrenze verworfen. Die Dächer stammen aus OpenStreetMap, der bundesweiten amtlichen Gebäudekarte und dem Kataster des Landes; Parkhäuser und Parkdecks werden nie maskiert.",
        "Das empfohlene Modell ist Dealer Vehicles OBB 2026-12-22.2 (YOLO11s-OBB, etwa 39 MB, AGPL-3.0), trainiert auf amtlichen Orthophotos von Autohaus-Grundstücken und auf Hugging Face veröffentlicht (JanisKre/dealer-vehicles-obb). Es läuft auf deinem Computer; für die Zählung wird kein Bild versendet. Unter Einstellungen → Datenquellen → „Fahrzeugerkennung“ kannst du stattdessen YOLO26s OBB wählen, ein allgemeines Luftbildmodell, oder ein eigenes Modell laden. Auf denselben 60 Teststandorten lag das empfohlene Modell im Mittel 5,2 Fahrzeuge je Standort daneben, YOLO26s 21,0.",
        "Die App lädt ein Modell nur, wenn die Datei zu ihrer Prüfsumme passt. Ein eigenes Modell, etwa eines aus dem Trainingsstudio, kennzeichnet jede Zählung mit „Eigenes Modell, nicht geprüft“.",
      ],
      fr: [
        "L’application récupère l’image aérienne du terrain, la ramène à 10 cm par pixel, la découpe en fenêtres qui se chevauchent et laisse le modèle de détection marquer chaque véhicule. Les véhicules comptés deux fois aux bords des fenêtres sont fusionnés, les « véhicules » sur des toits (souvent des panneaux solaires) retirés et ceux hors de la limite du terrain écartés. Les toits proviennent d’OpenStreetMap, de la carte officielle des bâtiments à l’échelle fédérale et du cadastre du Land ; les parkings couverts et à étages ne sont jamais masqués.",
        "Le modèle recommandé est Dealer Vehicles OBB 2026-12-22.2 (YOLO11s-OBB, environ 39 Mo, AGPL-3.0), entraîné sur des orthophotos officielles de terrains de concessionnaires et publié sur Hugging Face (JanisKre/dealer-vehicles-obb). Il fonctionne sur votre ordinateur ; aucune image n’est envoyée pour le comptage. Dans Réglages → Sources de données → « Détection des véhicules », vous pouvez choisir YOLO26s OBB, un modèle aérien généraliste, ou charger votre propre modèle à la place. Sur les mêmes 60 sites de test, l’écart moyen était de 5,2 véhicules par site pour le modèle recommandé et de 21,0 pour YOLO26s.",
        "L’application ne charge un modèle que si le fichier correspond à sa somme de contrôle. Un modèle personnel, par exemple issu du studio d’entraînement, marque chaque comptage « Modèle personnel, non vérifié ».",
      ],
    },
  },
  {
    id: "accuracy",
    title: { en: "How accurate it is", de: "Wie genau es ist", fr: "Quelle précision" },
    body: {
      en: [
        "On 60 dealership lots in Germany that the model had not seen in training (8,006 vehicles), the count was off by 5.2 vehicles per lot on average. 52 of the 60 lots were within 10 % of the reference count. Added up, the count was 1.3 % too low.",
        "Small lots are the weakest: a few missed vehicles weigh more there. Most reference counts were made with the help of a model and miss some vehicles themselves, so the true error may differ. On the 20 lots with the most careful reference counts it was 7.1 vehicles per lot and 3.7 % too low.",
        "Not measured: images from Esri, archived images and sites outside Germany. On coarser images the model misses more vehicles.",
      ],
      de: [
        "Auf 60 Autohaus-Grundstücken in Deutschland, die das Modell im Training nicht gesehen hat (8.006 Fahrzeuge), lag die Zählung im Mittel 5,2 Fahrzeuge je Grundstück daneben. 52 der 60 Grundstücke lagen innerhalb von 10 % der Referenzzählung. In der Summe war die Zählung 1,3 % zu niedrig.",
        "Am schwächsten sind kleine Grundstücke: Wenige übersehene Fahrzeuge fallen dort stärker ins Gewicht. Die meisten Referenzzählungen entstanden mit Modellhilfe und übersehen selbst einige Fahrzeuge, der wahre Fehler kann also abweichen. Auf den 20 Grundstücken mit den sorgfältigsten Referenzzählungen waren es 7,1 Fahrzeuge je Grundstück und 3,7 % zu wenig.",
        "Nicht gemessen: Bilder von Esri, archivierte Bilder und Standorte außerhalb Deutschlands. Auf gröberen Bildern übersieht das Modell mehr Fahrzeuge.",
      ],
      fr: [
        "Sur 60 terrains de concessionnaires en Allemagne que le modèle n’avait pas vus à l’entraînement (8 006 véhicules), le comptage s’écartait en moyenne de 5,2 véhicules par terrain. 52 des 60 terrains étaient à moins de 10 % du comptage de référence. Au total, le comptage était 1,3 % trop bas.",
        "Les petits terrains sont les plus fragiles : quelques véhicules manqués y pèsent davantage. La plupart des comptages de référence ont été faits avec l’aide d’un modèle et manquent eux-mêmes quelques véhicules ; l’erreur réelle peut donc différer. Sur les 20 terrains aux comptages de référence les plus soignés, l’écart était de 7,1 véhicules par terrain et de 3,7 % en moins.",
        "Non mesuré : les images d’Esri, les images archivées et les sites hors d’Allemagne. Sur des images plus grossières, le modèle manque davantage de véhicules.",
      ],
    },
    more: { page: "imagery", label: { en: "Aerial imagery", de: "Luftbilder", fr: "Imagerie aérienne" } },
  },
  {
    id: "effect-on-the-loss",
    title: { en: "What a counting error costs", de: "Was ein Zählfehler ausmacht", fr: "Ce que coûte une erreur de comptage" },
    body: {
      en: [
        "Exposure and gross EAL follow the count one to one: 5 % too few vehicles mean 5 % too little of both. At €28,000 per vehicle, 5 vehicles are €140,000 of exposure.",
        "Check by hand before you rely on a single site: small lots, old images, lots with many vans or trucks, and sites where count and declared vehicles differ a lot. You correct the count in the site detail; it then says “adjusted manually”.",
      ],
      de: [
        "Exposure und Brutto-EAL folgen der Zählung eins zu eins: 5 % zu wenig Fahrzeuge heißt 5 % zu wenig von beidem. Bei 28.000 € je Fahrzeug sind 5 Fahrzeuge 140.000 € Exposure.",
        "Prüfe von Hand, bevor du dich auf einen einzelnen Standort verlässt: kleine Grundstücke, alte Bilder, Gelände mit vielen Transportern oder Lkw und Standorte, an denen Zählung und gemeldete Fahrzeuge weit auseinanderliegen. Du korrigierst die Zahl im Standortdetail; dort steht dann „manuell angepasst“.",
      ],
      fr: [
        "L’exposition et l’EAL brute suivent le comptage à l’identique : 5 % de véhicules en moins signifient 5 % de moins pour les deux. À 28 000 € par véhicule, 5 véhicules représentent 140 000 € d’exposition.",
        "Vérifiez à la main avant de vous fier à un seul site : petits terrains, images anciennes, terrains avec beaucoup d’utilitaires ou de camions, et sites où le comptage et les véhicules déclarés divergent beaucoup. Le nombre se corrige dans le détail du site, qui indique alors « ajusté manuellement ».",
      ],
    },
    more: { page: "traceability", label: { en: "A site calculated by hand", de: "Ein Standort, von Hand gerechnet", fr: "Un site calculé à la main" } },
  },
  {
    id: "threshold",
    title: { en: "The detection threshold", de: "Die Erkennungsschwelle", fr: "Le seuil de détection" },
    body: {
      en: [
        "Leave it alone. The model gives every find a score, and only finds above the threshold count. The recommended model uses its own tested threshold of 0.55. The accuracy above holds only for that value.",
        "The [parameters](parameters#advanced) show 22 %. This default means “use the model’s own threshold”. Any other value replaces the model’s threshold in the next analysis: lower finds more and counts more false hits, higher misses more.",
      ],
      de: [
        "Nicht ändern. Das Modell bewertet jeden Fund, und nur Funde über der Schwelle zählen. Das empfohlene Modell nutzt seine eigene getestete Schwelle von 0,55. Die Genauigkeit oben gilt nur für diesen Wert.",
        "In den [Parametern](parameters#advanced) steht 22 %. Diese Vorgabe bedeutet „Schwelle des Modells verwenden“. Jeder andere Wert ersetzt die Schwelle des Modells bei der nächsten Analyse: Niedriger findet mehr und zählt mehr Fehltreffer, höher übersieht mehr.",
      ],
      fr: [
        "N’y touchez pas. Le modèle note chaque objet trouvé, et seuls ceux au-dessus du seuil comptent. Le modèle recommandé utilise son propre seuil testé de 0,55. La précision ci-dessus ne vaut que pour cette valeur.",
        "Les [paramètres](parameters#advanced) affichent 22 %. Cette valeur par défaut signifie « utiliser le seuil du modèle ». Toute autre valeur remplace le seuil du modèle à la prochaine analyse : plus bas, il trouve plus et compte plus de faux objets ; plus haut, il en manque davantage.",
      ],
    },
  },
  {
    id: "choose-a-model",
    title: { en: "Which model is active", de: "Welches Modell aktiv ist", fr: "Quel modèle est actif" },
    body: {
      en: [
        "“Manage model” in the settings shows the active model with its version. A new model changes only new counts. Stored counts stay until you analyze a site again, so analyze the whole portfolio again if you want to compare its sites.",
      ],
      de: [
        "„Modell verwalten“ in den Einstellungen zeigt das aktive Modell mit seiner Version. Ein neues Modell ändert nur neue Zählungen. Gespeicherte Zahlen bleiben, bis du einen Standort neu analysierst; analysiere also das ganze Portfolio neu, wenn du seine Standorte vergleichen willst.",
      ],
      fr: [
        "« Gérer le modèle » dans les réglages montre le modèle actif et sa version. Un nouveau modèle ne change que les nouveaux comptages. Les nombres enregistrés restent jusqu’à une nouvelle analyse du site ; relancez donc l’analyse de tout le portefeuille si vous voulez en comparer les sites.",
      ],
    },
    figure: {
      shot: "model-choice",
      caption: {
        en: "The model selection. The app also names the average error of each model on the same 60 test sites.",
        de: "Die Modellauswahl. Die App nennt auch die mittlere Abweichung jedes Modells auf denselben 60 Teststandorten.",
        fr: "Le choix du modèle. L’application indique aussi l’écart moyen de chaque modèle sur les mêmes 60 sites de test.",
      },
      legend: {
        en: [
          "The recommended model, trained on German dealership lots.",
          "A general model for comparison. It tends to count too few vehicles.",
          "Loads a model of your own. Its counts are marked “Own model, not verified”.",
        ],
        de: [
          "Das empfohlene Modell, trainiert auf deutschen Autohaus-Grundstücken.",
          "Ein allgemeines Modell zum Vergleich. Es zählt eher zu wenig Fahrzeuge.",
          "Lädt ein eigenes Modell. Seine Zählungen tragen den Hinweis „Eigenes Modell, nicht geprüft“.",
        ],
        fr: [
          "Le modèle recommandé, entraîné sur des terrains de concessionnaires allemands.",
          "Un modèle généraliste, pour comparer. Il a tendance à compter trop peu de véhicules.",
          "Charge votre propre modèle. Ses comptages portent la mention « Modèle personnel, non vérifié ».",
        ],
      },
    },
  },
  {
    id: "limitations",
    title: { en: "Limitations", de: "Grenzen", fr: "Limites" },
    body: {
      en: ["The count shows the vehicles on the capture date of the image, not today’s stock. Vehicles under roofs, carports or dense trees are invisible. The model knows one class, “vehicle”: it does not tell cars from vans or trucks, and all get the same value. The result is a screening estimate for underwriting triage, not an inventory count; you can add or remove vehicles on the map."],
      de: ["Die Zählung zeigt die Fahrzeuge am Aufnahmetag des Bildes, nicht den heutigen Bestand. Fahrzeuge unter Dächern, Carports oder dichten Bäumen sind unsichtbar. Das Modell kennt nur eine Klasse, „Fahrzeug“: Es unterscheidet Pkw nicht von Transportern oder Lkw, und alle erhalten denselben Wert. Das Ergebnis ist eine Screening-Schätzung für die Vorauswahl im Underwriting, keine Inventur; auf der Karte kannst du Fahrzeuge ergänzen oder entfernen."],
      fr: ["Le comptage montre les véhicules à la date de prise de vue, pas le stock actuel. Les véhicules sous des toits, carports ou arbres denses sont invisibles. Le modèle ne connaît qu’une classe, « véhicule » : il ne distingue pas les voitures des utilitaires ou des camions, et tous reçoivent la même valeur. Le résultat est une estimation de screening pour le tri en souscription, pas un inventaire ; vous pouvez ajouter ou retirer des véhicules sur la carte."],
    },
  },
  {
    id: "without-the-model",
    title: { en: "Without the model", de: "Ohne das Modell", fr: "Sans le modèle" },
    body: {
      en: ["Installers contain the model. If it is missing, the app offers to install it. Without it the app still runs: it estimates the vehicles from the lot area and marks it as an estimate, but shows “no EAL · not counted” instead of a hail EAL until the model or a hand count supplies one. For a build from source, `npm run fetch:model` in desktop-app/ downloads the pinned model and checks its hash."],
      de: ["Die Installer enthalten das Modell. Fehlt es, bietet die App die Installation an. Ohne Modell läuft die App trotzdem: Sie schätzt die Fahrzeuge aus der Grundstücksfläche und markiert sie als Schätzung, zeigt aber „keine EAL · nicht gezählt“ statt einer Hagel-EAL, bis das Modell oder eine Handzählung eine Zahl liefert. Bei einem Build aus dem Quellcode lädt `npm run fetch:model` in desktop-app/ das festgelegte Modell und prüft seinen Hash."],
      fr: ["Les installateurs contiennent le modèle. S’il manque, l’application propose de l’installer. Sans lui, l’application fonctionne quand même : elle estime les véhicules à partir de la surface du terrain et le signale comme estimation, mais affiche « pas d’EAL · non compté » au lieu d’une EAL grêle tant que le modèle ou un comptage manuel ne fournit pas de chiffre. Pour une compilation depuis les sources, `npm run fetch:model` dans desktop-app/ télécharge le modèle prévu et vérifie son empreinte."],
    },
  },
];

/**
 * Vehicle count at coarser resolution (docs/imagery-sources.md,
 * "Resolution and the vehicle count"): the 20 validation lots, degraded
 * from 10 cm, app pipeline, round-02 at base confidence 0.30.
 */
const RESOLUTION_RESULTS = [
  { cm: 10, change: 0, mae: 7.7, within10: 90 },
  { cm: 20, change: 0.4, mae: 8.4, within10: 95 },
  { cm: 25, change: -2.1, mae: 7.3, within10: 85 },
  { cm: 30, change: -3.4, mae: 9.1, within10: 75 },
  { cm: 40, change: -10.5, mae: 13.7, within10: 60 },
  { cm: 50, change: -22.9, mae: 29.6, within10: 45 },
];

const RESOLUTION_HEAD: Localized<[string, string, string, string]> = {
  en: ["Resolution", "Vehicles counted vs. 10 cm", "Average error per lot", "Lots within 10 %"],
  de: ["Auflösung", "Gezählte Fahrzeuge ggü. 10 cm", "Mittlere Abweichung je Grundstück", "Grundstücke innerhalb 10 %"],
  fr: ["Résolution", "Véhicules comptés vs 10 cm", "Écart moyen par terrain", "Terrains à moins de 10 %"],
};

const VEHICLES: Localized = { en: "vehicles", de: "Fahrzeuge", fr: "véhicules" };

function ResolutionTable({ lang }: { lang: Lang }): React.JSX.Element {
  const n = (v: number, digits = 1): string =>
    v.toLocaleString(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return (
    <div className="mt-4 overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left">
          <tr>
            {RESOLUTION_HEAD[lang].map((h) => (
              <th key={h} className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {RESOLUTION_RESULTS.map((r) => (
            <tr key={r.cm}>
              <td className="px-3 py-2">{r.cm} cm</td>
              <td className="px-3 py-2">
                {r.change === 0 ? "—" : `${r.change > 0 ? "+" : "−"}${n(Math.abs(r.change))} %`}
              </td>
              <td className="px-3 py-2">
                {n(r.mae)} {VEHICLES[lang]}
              </td>
              <td className="px-3 py-2">{r.within10} %</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const IMAGERY: Section[] = [
  {
    id: "automatic",
    title: { en: "What “Automatic” does", de: "Was „Automatisch“ macht", fr: "Ce que fait « Automatique »" },
    body: {
      en: [
        "For every location the app compares the images it can get: the official aerial image (orthophoto) of the federal state, available in 15 states at 10–20 cm per pixel, and Esri World Imagery. For counting vehicles only images at 25 cm or finer qualify; among them the newest wins, unless a sharper one is at most half a year older.",
        "The image used, its capture date and its resolution are stored with every count and shown in the location’s detail and in the map legend. Outside Germany and in Hamburg, “Automatic” uses Esri.",
        "Sometimes a state’s service sends empty white tiles or does not answer; Baden-Württemberg’s did in December 2026. The app recognises this and takes the next source: a second service of the state where there is one, else Esri. The location’s detail names the source that had no image. If no source has an image, the app says that nothing was counted instead of reporting 0 vehicles.",
      ],
      de: [
        "Für jeden Standort vergleicht die App die Bilder, die sie bekommen kann: das amtliche Luftbild (Orthophoto) des Bundeslandes, in 15 Ländern mit 10–20 cm pro Pixel, und Esri World Imagery. Für die Fahrzeugzählung kommen nur Bilder mit 25 cm oder feiner in Frage; unter ihnen gewinnt das neueste, es sei denn, ein schärferes ist höchstens ein halbes Jahr älter.",
        "Das verwendete Bild, sein Aufnahmedatum und seine Auflösung werden mit jeder Zählung gespeichert und im Standortdetail und in der Kartenlegende angezeigt. Außerhalb Deutschlands und in Hamburg nimmt „Automatisch“ Esri.",
        "Manchmal liefert der Dienst eines Landes leere weiße Kacheln oder antwortet nicht, so im Dezember 2026 der von Baden-Württemberg. Die App erkennt das und nimmt die nächste Quelle: einen zweiten Dienst des Landes, wo es ihn gibt, sonst Esri. Das Standortdetail nennt die Quelle ohne Bild. Hat keine Quelle ein Bild, meldet die App, dass nicht gezählt wurde, und nicht 0 Fahrzeuge.",
      ],
      fr: [
        "Pour chaque site, l’application compare les images disponibles : l’image aérienne officielle (orthophoto) du Land, disponible dans 15 Länder à 10–20 cm par pixel, et Esri World Imagery. Pour le comptage des véhicules, seules les images à 25 cm ou mieux sont retenues ; parmi elles, la plus récente l’emporte, sauf si une plus nette a au plus six mois de plus.",
        "L’image utilisée, sa date de prise de vue et sa résolution sont enregistrées avec chaque comptage et affichées dans le détail du site et la légende de la carte. Hors d’Allemagne et à Hambourg, « Automatique » utilise Esri.",
        "Il arrive que le service d’un Land envoie des tuiles blanches vides ou ne réponde pas, comme celui du Bade-Wurtemberg en décembre 2026. L’application le reconnaît et prend la source suivante : un second service du Land s’il existe, sinon Esri. Le détail du site nomme la source sans image. Si aucune source n’a d’image, l’application indique que rien n’a été compté, et non 0 véhicule.",
      ],
    },
  },
  {
    id: "esri-in-germany",
    title: { en: "What Esri shows in Germany", de: "Was Esri in Deutschland zeigt", fr: "Ce qu’Esri montre en Allemagne" },
    body: {
      en: [
        "Do not expect one quality from “Esri World Imagery”. At 200 dealership locations we checked in November 2026, half had an official aerial image at 10–20 cm, mostly from 2020 or 2021. The other half had only images at 30–50 cm, mostly satellite images from 2024 or 2025. “Automatic” uses the state’s aerial image wherever it is newer or sharper.",
      ],
      de: [
        "Erwarte von „Esri World Imagery“ keine einheitliche Qualität. Von 200 Autohaus-Standorten, die wir im November 2026 geprüft haben, hatte die Hälfte ein amtliches Luftbild mit 10–20 cm, meist von 2020 oder 2021. Die andere Hälfte hatte nur Bilder mit 30–50 cm, meist Satellitenbilder von 2024 oder 2025. „Automatisch“ nimmt das amtliche Luftbild des Landes, wo es neuer oder schärfer ist.",
      ],
      fr: [
        "N’attendez pas une qualité uniforme d’« Esri World Imagery ». Sur 200 sites de concessionnaires vérifiés en novembre 2026, la moitié avait une image aérienne officielle à 10–20 cm, le plus souvent de 2020 ou 2021. L’autre moitié n’avait que des images à 30–50 cm, surtout des images satellite de 2024 ou 2025. « Automatique » utilise l’image aérienne du Land là où elle est plus récente ou plus nette.",
      ],
    },
  },
];

const RESOLUTION_TITLE: Localized = {
  en: "How many vehicles a coarser image costs",
  de: "Wie viele Fahrzeuge ein gröberes Bild kostet",
  fr: "Combien de véhicules coûte une image plus grossière",
};

const RESOLUTION_TEXT: Localized<[string, string]> = {
  en: [
    "We took 20 labeled dealership lots (about 2,800 vehicles), made their 10 cm images coarser and let the app count again. This was done with the previous detection model, so read the table for the trend, not as the accuracy of today’s model. The table compares each resolution with the count on the 10 cm image and with the labeled count.",
    "Fewer vehicles mean a lower EAL for the location. The share of lots within 10 % of the labeled count shows how reliable a single location is. The measurement simulates a coarser image; real satellite images are also taken at an angle and on another day, so their counts can differ more.",
  ],
  de: [
    "Wir haben 20 gelabelte Autohaus-Grundstücke (rund 2.800 Fahrzeuge) von 10 cm künstlich vergröbert und die App erneut zählen lassen. Gezählt hat das vorige Erkennungsmodell; lies die Tabelle also als Trend, nicht als Genauigkeit des heutigen Modells. Die Tabelle vergleicht jede Auflösung mit der Zählung auf dem 10-cm-Bild und mit der gelabelten Zahl.",
    "Weniger Fahrzeuge bedeuten eine niedrigere EAL für den Standort. Der Anteil der Grundstücke innerhalb von 10 % der gelabelten Zahl zeigt, wie verlässlich ein einzelner Standort ist. Die Messung simuliert ein gröberes Bild; echte Satellitenbilder sind zusätzlich schräg und an einem anderen Tag aufgenommen, ihre Zählung kann daher stärker abweichen.",
  ],
  fr: [
    "Nous avons pris 20 terrains de concessionnaires annotés (environ 2 800 véhicules), rendu leurs images de 10 cm plus grossières et laissé l’application compter à nouveau. Ce comptage a été fait avec le modèle de détection précédent ; lisez donc le tableau comme une tendance, pas comme la précision du modèle actuel. Le tableau compare chaque résolution au comptage sur l’image de 10 cm et au nombre annoté.",
    "Moins de véhicules signifie une EAL plus basse pour le site. La part des terrains à moins de 10 % du nombre annoté montre la fiabilité d’un site isolé. La mesure simule une image plus grossière ; les vraies images satellite sont en plus prises en oblique et à une autre date, leur comptage peut donc s’écarter davantage.",
  ],
};

const IMAGERY_AFTER: Section[] = [
  {
    id: "which-to-choose",
    title: { en: "Which setting to choose", de: "Welche Einstellung wählen", fr: "Quel réglage choisir" },
    body: {
      en: ["Keep “Automatic”. Choose “Esri World Imagery” to compare, or briefly if a state service is down. Choose “Own source” if your company licenses an imagery service; your IT connects it, and the app uses it wherever it has an image and the automatic choice elsewhere."],
      de: ["„Automatisch“ beibehalten. „Esri World Imagery“ zum Vergleichen oder kurzzeitig, wenn ein Landesdienst gestört ist. „Eigene Quelle“, wenn ihr einen Bilddienst lizenziert habt; die IT bindet ihn an, und die App nutzt ihn überall dort, wo er ein Bild hat, sonst die automatische Auswahl."],
      fr: ["Gardez « Automatique ». Choisissez « Esri World Imagery » pour comparer, ou brièvement si un service régional est en panne. Choisissez « Source personnelle » si votre entreprise dispose d’un service d’imagerie sous licence ; le service informatique le connecte, et l’application l’utilise partout où il a une image, sinon le choix automatique."],
    },
  },
  {
    id: "limitations",
    title: { en: "Limitations", de: "Grenzen", fr: "Limites" },
    body: {
      en: ["20 lots are few, and the model used for the table had seen 9 of them in training. The Esri sample asked for one point per location. Esri and the state services change their images over time; the app always reads the current capture date."],
      de: ["20 Grundstücke sind wenige, und 9 davon kannte das Modell der Tabelle aus dem Training. Die Esri-Stichprobe fragte einen Punkt je Standort ab. Esri und die Landesdienste tauschen ihre Bilder mit der Zeit aus; die App liest immer das aktuelle Aufnahmedatum."],
      fr: ["20 terrains, c’est peu, et le modèle utilisé pour le tableau en avait vu 9 à l’entraînement. L’échantillon Esri portait sur un point par site. Esri et les services régionaux remplacent leurs images au fil du temps ; l’application lit toujours la date de prise de vue actuelle."],
    },
    more: { page: "stock-over-time", label: { en: "Older images: stock over time", de: "Ältere Bilder: Bestand über die Zeit", fr: "Images plus anciennes : stock dans le temps" } },
  },
];

function imageryPage(lang: Lang): React.ReactNode {
  return (
    <>
      <Sections sections={IMAGERY} lang={lang} />
      <section>
        <H2 id="resolution">{RESOLUTION_TITLE[lang]}</H2>
        <p className="mt-4">{RESOLUTION_TEXT[lang][0]}</p>
        <ResolutionTable lang={lang} />
        <p className="text-muted-foreground mt-4">{RESOLUTION_TEXT[lang][1]}</p>
      </section>
      <Sections sections={IMAGERY_AFTER} lang={lang} />
    </>
  );
}

export const IMAGERY_PAGE: Localized<React.ReactNode> = {
  en: imageryPage("en"),
  de: imageryPage("de"),
  fr: imageryPage("fr"),
};

export const DETECTION_PAGE: Localized<React.ReactNode> = {
  en: <Sections sections={DETECTION} lang="en" />,
  de: <Sections sections={DETECTION} lang="de" />,
  fr: <Sections sections={DETECTION} lang="fr" />,
};
