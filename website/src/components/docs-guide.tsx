import { A, Code, H2 } from "@/components/docs-blocks";
import type { DocSlug } from "@/lib/docs-pages";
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
        "Which provider? OpenAI and Anthropic Claude are fast and good, cost per use and receive the data each feature needs. A local model (for example with Ollama) costs nothing and keeps everything on your computer, but answers more slowly and needs enough memory; on 16 GB only small models run well. “Own server” is for a company server or proxy that your IT provides. If in doubt, ask your IT or data protection team whether a cloud provider is allowed.",
        "Access key (API key): a password that lets the app use your account with the provider. You create it in the provider’s web console (OpenAI: platform.openai.com, Anthropic: console.anthropic.com). The app stores it encrypted in your operating system’s keychain. “Advanced: company proxy” stays empty unless your IT gives you an address.",
      ],
      de: [
        "Optional. Ein Sprachmodell (Large Language Model, LLM) ist eine KI, die Text versteht und schreibt, etwa das Modell hinter ChatGPT. In der App erklärt es Ergebnisse, schreibt Memos und Nachrichten an Händler, ordnet die Prüfliste und beantwortet Fragen im Chat. Fahrzeugzahlen, Hagelzonen, Beträge und EAL rechnet immer die App; die KI zitiert sie nur.",
        "Welcher Anbieter? OpenAI und Anthropic Claude sind schnell und gut, kosten je Nutzung und erhalten die Daten, die die jeweilige Funktion braucht. Ein lokales Modell (etwa mit Ollama) kostet nichts und lässt alles auf deinem Computer, antwortet aber langsamer und braucht genug Arbeitsspeicher; mit 16 GB laufen nur kleine Modelle gut. „Eigener Server“ ist für einen Firmenserver oder Proxy, den die IT bereitstellt. Ob ein Cloud-Anbieter erlaubt ist, klärt im Zweifel die IT oder der Datenschutz.",
        "Zugangsschlüssel (API-Key): ein Passwort, mit dem die App dein Konto beim Anbieter nutzt. Du erstellst ihn in der Web-Konsole des Anbieters (OpenAI: platform.openai.com, Anthropic: console.anthropic.com). Die App speichert ihn verschlüsselt im Schlüsselbund des Betriebssystems. „Erweitert: Firmen-Proxy“ bleibt leer, außer die IT nennt dir eine Adresse.",
      ],
      fr: [
        "Facultatif. Un modèle de langage (large language model, LLM) est une IA qui comprend et écrit du texte, comme le modèle derrière ChatGPT. Dans l’application, il explique les résultats, rédige des notes et des messages aux concessionnaires, ordonne la file de contrôle et répond aux questions dans le chat. Le nombre de véhicules, les zones de grêle, les montants et l’EAL sont toujours calculés par l’application ; l’IA ne fait que les citer.",
        "Quel fournisseur ? OpenAI et Anthropic Claude sont rapides et performants, facturés à l’usage et reçoivent les données dont chaque fonction a besoin. Un modèle local (par exemple avec Ollama) ne coûte rien et garde tout sur votre ordinateur, mais répond plus lentement et demande assez de mémoire ; avec 16 Go, seuls les petits modèles tournent bien. « Serveur propre » sert pour un serveur d’entreprise ou un proxy fourni par le service informatique. En cas de doute, le service informatique ou la protection des données décide si un fournisseur cloud est autorisé.",
        "Clé d’accès (clé API) : un mot de passe qui permet à l’application d’utiliser votre compte chez le fournisseur. Vous la créez dans la console web du fournisseur (OpenAI : platform.openai.com, Anthropic : console.anthropic.com). L’application la stocke chiffrée dans le trousseau du système. « Avancé : proxy d’entreprise » reste vide, sauf si le service informatique vous donne une adresse.",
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
      en: ["Records every request the app sends to an AI provider and every call another AI tool makes through the access described below: when, for which feature, to which model and server, how long it took and how many tokens it used, with the text sent and the answer. Images are counted, not stored. It stays on this computer. By default it keeps the newest 5,000 entries (1,000 to 100,000 can be chosen, with an optional maximum age); it can be exported as JSON or CSV, cleared or switched off. Useful to show auditors or your data protection team what left the app."],
      de: ["Hält jede Anfrage fest, die die App an einen KI-Anbieter sendet, und jeden Aufruf, den ein anderes KI-Werkzeug über den unten beschriebenen Zugriff macht: wann, für welche Funktion, an welches Modell und welchen Server, wie lange es dauerte und wie viele Tokens es verbrauchte, dazu den gesendeten Text und die Antwort. Bilder werden gezählt, nicht gespeichert. Es bleibt auf diesem Computer. Ab Werk behält es die neuesten 5.000 Einträge (wählbar sind 1.000 bis 100.000, dazu ein optionales Höchstalter); es lässt sich als JSON oder CSV exportieren, leeren oder abschalten. Nützlich, um Prüfern oder dem Datenschutz zu zeigen, was die App verlassen hat."],
      fr: ["Enregistre chaque requête que l’application envoie à un fournisseur d’IA et chaque appel qu’un autre outil d’IA effectue par l’accès décrit plus bas : quand, pour quelle fonction, à quel modèle et à quel serveur, la durée et le nombre de jetons consommés, avec le texte envoyé et la réponse. Les images sont comptées, pas enregistrées. Il reste sur cet ordinateur. Par défaut, il garde les 5 000 entrées les plus récentes (de 1 000 à 100 000 au choix, avec un âge maximal facultatif) ; il peut être exporté en JSON ou CSV, vidé ou désactivé. Utile pour montrer aux auditeurs ou à la protection des données ce qui a quitté l’application."],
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
        "For IT; also on the AI tab, and off by default. The opposite direction to MCP servers: here the app itself provides data. Other AI programs on this computer, such as Claude Desktop or Claude Code, can read the portfolio and, with a second switch, operate the app (open a portfolio, show a location, start an analysis). Every action appears in the app, and every call is written to the AI record book.",
        "Only programs on this computer that hold the token (a kind of password for programs) get in. They receive names, postcode and town, hail zone, vehicle counts, EAL, exposure and sources; never notes, street addresses, coordinates or lot boundaries. The connected program may send this data to its own AI model.",
      ],
      de: [
        "Für die IT; ebenfalls im Reiter KI und ab Werk ausgeschaltet. Die Gegenrichtung zu MCP-Servern: Hier stellt die App selbst Daten bereit. Andere KI-Programme auf diesem Computer, etwa Claude Desktop oder Claude Code, können das Portfolio lesen und mit einem zweiten Schalter die App bedienen (Portfolio öffnen, Standort zeigen, Analyse starten). Jede Aktion erscheint in der App, und jeder Aufruf steht im KI-Protokollbuch.",
        "Zugriff haben nur Programme auf diesem Computer, die das Token kennen (eine Art Passwort für Programme). Sie erhalten Namen, Postleitzahl und Ort, Hagelzone, Fahrzeugzahlen, EAL, Exposure und Quellen; nie Notizen, Straßenadressen, Koordinaten oder Grundstücksgrenzen. Das verbundene Programm kann diese Daten an sein eigenes KI-Modell senden.",
      ],
      fr: [
        "Pour le service informatique ; également dans l’onglet IA et désactivé par défaut. Le sens inverse des serveurs MCP : ici, l’application fournit elle-même des données. D’autres programmes d’IA sur cet ordinateur, comme Claude Desktop ou Claude Code, peuvent lire le portefeuille et, avec un second interrupteur, piloter l’application (ouvrir un portefeuille, afficher un site, lancer une analyse). Chaque action apparaît dans l’application, et chaque appel est inscrit au journal de l’IA.",
        "Seuls les programmes de cet ordinateur qui connaissent le jeton (une sorte de mot de passe pour programmes) y accèdent. Ils reçoivent noms, code postal et ville, zone de grêle, nombre de véhicules, EAL, exposition et sources ; jamais les notes, adresses, coordonnées ni limites de terrain. Le programme connecté peut envoyer ces données à son propre modèle d’IA.",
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
    body: {
      en: ["Install the detection model once when the app asks. It counts vehicles on the aerial image on this computer. Without it, the app only estimates the exposure from the lot area and shows no hail EAL."],
      de: ["Das Erkennungsmodell einmal installieren, wenn die App danach fragt. Es zählt die Fahrzeuge im Luftbild auf diesem Computer. Ohne es schätzt die App nur die Exposure aus der Grundstücksfläche und zeigt keine Hagel-EAL."],
      fr: ["Installez le modèle de détection une fois, quand l’application le propose. Il compte les véhicules sur l’image aérienne, sur cet ordinateur. Sans lui, l’application estime seulement l’exposition à partir de la surface du terrain et n’affiche pas d’EAL grêle."],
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
      en: ["Buildings, land areas and dealer entries come from OpenStreetMap, the free world map, through public servers (Overpass). Leave the field empty. Your IT can enter its own Overpass server if the public ones are often busy."],
      de: ["Gebäude, Grundstücksflächen und Händler-Einträge kommen aus OpenStreetMap, der freien Weltkarte, über öffentliche Server (Overpass). Das Feld leer lassen. Die IT kann einen eigenen Overpass-Server eintragen, wenn die öffentlichen oft ausgelastet sind."],
      fr: ["Les bâtiments, surfaces et concessionnaires proviennent d’OpenStreetMap, la carte libre du monde, via des serveurs publics (Overpass). Laissez le champ vide. Le service informatique peut indiquer son propre serveur Overpass si les serveurs publics sont souvent saturés."],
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
        "“Create backup” writes your portfolios, settings, chats and the AI record book into one file you choose. The image cache is not included, and stored access keys stay readable only for you on this computer. “Restore backup” replaces the current data, keeps the previous database as a copy and restarts the app.",
        "“Clear geocoding cache” removes the stored address lookups, which are otherwise kept for 30 days.",
      ],
      de: [
        "„Backup erstellen“ schreibt deine Portfolios, Einstellungen, Chats und das KI-Protokollbuch in eine Datei deiner Wahl. Der Bild-Cache ist nicht enthalten, und gespeicherte Zugangsschlüssel bleiben nur für dich auf diesem Computer lesbar. „Backup wiederherstellen“ ersetzt die aktuellen Daten, behält die bisherige Datenbank als Kopie und startet die App neu.",
        "„Geocoding-Cache leeren“ entfernt die gespeicherten Adressabfragen, die sonst 30 Tage aufbewahrt werden.",
      ],
      fr: [
        "« Créer une sauvegarde » écrit vos portefeuilles, réglages, chats et le journal de l’IA dans un fichier de votre choix. Le cache d’images n’est pas inclus, et les clés d’accès enregistrées ne restent lisibles que pour vous sur cet ordinateur. « Restaurer une sauvegarde » remplace les données actuelles, conserve la base précédente en copie et redémarre l’application.",
        "« Vider le cache de géocodage » supprime les recherches d’adresses enregistrées, conservées sinon pendant 30 jours.",
      ],
    },
    more: { page: "privacy", label: { en: "Privacy & data", de: "Datenschutz & Daten", fr: "Confidentialité & données" } },
  },
  {
    id: "app-support",
    title: { en: "App & support", de: "App & Support", fr: "Application et support" },
    body: {
      en: ["On the General tab. The update check asks the project’s releases at start-up and once a day; on Windows an update is downloaded and installed at the next restart, on macOS the app links to the release page. “Export diagnostics” writes a support file with versions, settings without keys, record counts and the recent log; it holds no portfolio, but the log can name sites you analysed. “Delete all data” removes the database, backups, cache and logs and restarts the app; only the detection model is kept."],
      de: ["Im Tab Allgemein. Die Update-Prüfung fragt beim Start und einmal täglich die Releases des Projekts ab; unter Windows wird ein Update geladen und beim nächsten Neustart installiert, unter macOS verlinkt die App die Release-Seite. „Diagnose exportieren“ schreibt eine Support-Datei mit Versionen, Einstellungen ohne Schlüssel, Datensatzzahlen und dem jüngsten Protokoll; sie enthält kein Portfolio, das Protokoll kann aber analysierte Standorte nennen. „Alle Daten löschen“ entfernt Datenbank, Backups, Cache und Protokolle und startet die App neu; nur das Erkennungsmodell bleibt."],
      fr: ["Dans l’onglet Général. La vérification des mises à jour interroge les versions du projet au démarrage puis une fois par jour ; sous Windows, la mise à jour est téléchargée et installée au prochain redémarrage, sous macOS l’application renvoie vers la page des versions. « Exporter le diagnostic » écrit un fichier de support avec versions, réglages sans clés, nombres d’enregistrements et journal récent ; il ne contient aucun portefeuille, mais le journal peut nommer des sites analysés. « Supprimer toutes les données » efface la base, les sauvegardes, le cache et les journaux, puis redémarre l’application ; seul le modèle de détection est conservé."],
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
    en: "The hail damage to expect at a location on average per year: number of vehicles × how often hail of each size occurs in the hail zone × the damage per vehicle. A screening estimate, not a price.",
    de: "Der Hagelschaden, der an einem Standort im Mittel pro Jahr zu erwarten ist: Fahrzeugzahl × wie oft Hagel welcher Größe in der Hagelzone fällt × Schaden je Fahrzeug. Eine Screening-Schätzung, kein Preis.",
    fr: "Les dommages de grêle attendus en moyenne par an sur un site : nombre de véhicules × fréquence de la grêle de chaque taille dans la zone × dommage par véhicule. Une estimation de screening, pas un prix." } },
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
    en: "An aerial photo from a survey flight, corrected so that it is true to scale like a map. German states publish them at 10–20 cm per pixel and refly every two to three years.",
    de: "Ein Luftbild aus einem Bildflug, so entzerrt, dass es maßstabsgetreu wie eine Karte ist. Die Bundesländer veröffentlichen sie mit 10–20 cm pro Pixel und befliegen alle zwei bis drei Jahre neu.",
    fr: "Une photo aérienne issue d’un vol, corrigée pour être à l’échelle comme une carte. Les Länder allemands les publient à 10–20 cm par pixel et refont un vol tous les deux à trois ans." } },
  { id: "openstreetmap", term: { en: "OpenStreetMap / Overpass", de: "OpenStreetMap / Overpass", fr: "OpenStreetMap / Overpass" }, text: {
    en: "OpenStreetMap is a free world map made by volunteers. Overpass is the service the app uses to ask it for buildings, areas and dealers.",
    de: "OpenStreetMap ist eine freie Weltkarte, die Freiwillige erstellen. Overpass ist der Dienst, über den die App dort Gebäude, Flächen und Händler abfragt.",
    fr: "OpenStreetMap est une carte libre du monde réalisée par des bénévoles. Overpass est le service par lequel l’application y demande bâtiments, surfaces et concessionnaires." } },
  { id: "resolution", term: { en: "Resolution (cm per pixel)", de: "Auflösung (cm pro Pixel)", fr: "Résolution (cm par pixel)" }, text: {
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

/** Renders `code` spans inside a plain string. */
function rich(text: string): React.ReactNode {
  const parts = text.split("`");
  if (parts.length === 1) return text;
  return parts.map((part, i) => (i % 2 === 1 ? <Code key={i}>{part}</Code> : part));
}

const GLOSSARY_WORKFLOW: Term[] = [
  { id: "accumulation", term: { en: "Accumulation", de: "Kumulation", fr: "Cumul" }, text: {
    en: "Sites that lie close together and can be hit by the same storm. Two sites belong together when they are at most 10 km apart (adjustable); neighbours chain, so an accumulation can be larger than that.",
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
    de: "Die Exposure einer Kumulation × ein fester Schadensatz (ab Werk 15 %). Eine Was-wäre-wenn-Zahl, kein PML aus einem Katastrophenmodell.",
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
    de: "Der im Vertrag deklarierte Wert des Bestands. Die App vergleicht ihn mit der gezählten Exposure und nutzt ihn als Exposure, solange es keine Zählung gibt.",
    fr: "La valeur du stock déclarée au contrat. L’application la compare à l’exposition comptée et l’utilise comme exposition tant qu’il n’y a pas de comptage." } },
];

const MORE: Localized = { en: "More:", de: "Mehr:", fr: "Plus :" };

export function Sections({ sections, lang }: { sections: Section[]; lang: Lang }): React.JSX.Element {
  return (
    <>
      {sections.map((s) => (
        <section key={s.id}>
          <H2 id={s.id}>{s.title[lang]}</H2>
          {s.body[lang].map((text, i) => (
            <p key={i} className={i > 0 ? "text-muted-foreground mt-4" : "mt-4"}>
              {rich(text)}
            </p>
          ))}
          {s.list && (
            <ul className="text-muted-foreground mt-4 list-disc space-y-1 pl-5">
              {s.list[lang].map((item, i) => (
                <li key={i}>{rich(item)}</li>
              ))}
            </ul>
          )}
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
  en: "Terms that appear in the app, explained without jargon.",
  de: "Begriffe, die in der App vorkommen, ohne Fachjargon erklärt.",
  fr: "Les termes qui apparaissent dans l’application, expliqués sans jargon.",
};

function glossaryPage(lang: Lang): React.ReactNode {
  const terms = [...GLOSSARY, ...GLOSSARY_WORKFLOW].sort((a, b) => a.term[lang].localeCompare(b.term[lang], lang));
  return (
    <>
      <p>{GLOSSARY_INTRO[lang]}</p>
      <dl className="divide-y rounded-lg border">
        {terms.map((t) => (
          <div key={t.id} id={t.id} className="scroll-mt-20 px-4 py-3">
            <dt className="font-medium">{t.term[lang]}</dt>
            <dd className="text-muted-foreground mt-1 text-sm">{t.text[lang]}</dd>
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
        "The recommended model is Dealer Vehicles OBB 2026-12-22.2 (YOLO11s-OBB, about 39 MB, AGPL-3.0), trained on German state orthophotos of dealership lots and published on Hugging Face (JanisKre/dealer-vehicles-obb). It runs on your computer; no image is sent anywhere for counting. In Settings → Vehicle detection you can choose YOLO26s OBB, a general aerial model, or load your own model instead. On the same 60 test sites the recommended model was off by 5.2 vehicles per site on average, YOLO26s by 21.0.",
        "The app loads a model only if the file matches its checksum. Your own model, for example one from the training studio, marks every count as “Own model, not verified”.",
      ],
      de: [
        "Die App holt das Luftbild des Grundstücks, bringt es auf 10 cm pro Pixel, teilt es in überlappende Ausschnitte und lässt das Erkennungsmodell jedes Fahrzeug markieren. Doppelt gezählte Fahrzeuge an Ausschnitträndern werden zusammengeführt, „Fahrzeuge“ auf Gebäudedächern (oft Solarmodule) entfernt und Fahrzeuge außerhalb der Grundstücksgrenze verworfen. Die Dächer stammen aus OpenStreetMap, der bundesweiten amtlichen Gebäudekarte und dem Kataster des Landes; Parkhäuser und Parkdecks werden nie maskiert.",
        "Das empfohlene Modell ist Dealer Vehicles OBB 2026-12-22.2 (YOLO11s-OBB, etwa 39 MB, AGPL-3.0), trainiert auf amtlichen Orthophotos von Autohaus-Grundstücken und auf Hugging Face veröffentlicht (JanisKre/dealer-vehicles-obb). Es läuft auf deinem Computer; für die Zählung wird kein Bild versendet. Unter Einstellungen → Fahrzeugerkennung kannst du stattdessen YOLO26s OBB wählen, ein allgemeines Luftbildmodell, oder ein eigenes Modell laden. Auf denselben 60 Teststandorten lag das empfohlene Modell im Mittel 5,2 Fahrzeuge je Standort daneben, YOLO26s 21,0.",
        "Die App lädt ein Modell nur, wenn die Datei zu ihrer Prüfsumme passt. Ein eigenes Modell, etwa eines aus dem Trainingsstudio, kennzeichnet jede Zählung mit „Eigenes Modell, nicht geprüft“.",
      ],
      fr: [
        "L’application récupère l’image aérienne du terrain, la ramène à 10 cm par pixel, la découpe en fenêtres qui se chevauchent et laisse le modèle de détection marquer chaque véhicule. Les véhicules comptés deux fois aux bords des fenêtres sont fusionnés, les « véhicules » sur des toits (souvent des panneaux solaires) retirés et ceux hors de la limite du terrain écartés. Les toits proviennent d’OpenStreetMap, de la carte officielle des bâtiments à l’échelle fédérale et du cadastre du Land ; les parkings couverts et à étages ne sont jamais masqués.",
        "Le modèle recommandé est Dealer Vehicles OBB 2026-12-22.2 (YOLO11s-OBB, environ 39 Mo, AGPL-3.0), entraîné sur des orthophotos officielles de terrains de concessionnaires et publié sur Hugging Face (JanisKre/dealer-vehicles-obb). Il fonctionne sur votre ordinateur ; aucune image n’est envoyée pour le comptage. Dans Paramètres → Détection des véhicules, vous pouvez choisir YOLO26s OBB, un modèle aérien généraliste, ou charger votre propre modèle à la place. Sur les mêmes 60 sites de test, l’écart moyen était de 5,2 véhicules par site pour le modèle recommandé et de 21,0 pour YOLO26s.",
        "L’application ne charge un modèle que si le fichier correspond à sa somme de contrôle. Un modèle personnel, par exemple issu du studio d’entraînement, marque chaque comptage « Modèle personnel, non vérifié ».",
      ],
    },
  },
  {
    id: "accuracy",
    title: { en: "How accurate it is", de: "Wie genau es ist", fr: "Quelle précision" },
    body: {
      en: [
        "On 20 hand-labelled dealership lots (2,813 vehicles, 10 cm imagery) the app’s count was off by 7.7 vehicles per lot on average and 3.4 % too high overall; 18 of the 20 lots were within 10 % of the hand count. The model had seen 9 of these lots in training, so on new lots the error is likely somewhat larger. In a stricter test on 60 lots that no model has seen (8,006 vehicles), it was off by 5.6 vehicles per lot on average and 1.1 % too high overall; 50 of the 60 lots were within 10 %. Most of those labels were made with model assistance and miss some vehicles themselves.",
        "Accuracy depends on the image: on coarser images the model misses vehicles. See the imagery page for how much.",
      ],
      de: [
        "Auf 20 von Hand gelabelten Autohaus-Grundstücken (2.813 Fahrzeuge, Bilder mit 10 cm) lag die Zählung der App im Mittel 7,7 Fahrzeuge je Grundstück daneben und insgesamt 3,4 % zu hoch; 18 der 20 Grundstücke lagen innerhalb von 10 % der Handzählung. 9 dieser Grundstücke kannte das Modell aus dem Training, auf neuen Grundstücken ist der Fehler also vermutlich etwas größer. In einem strengeren Test auf 60 Grundstücken, die kein Modell gesehen hat (8.006 Fahrzeuge), lag sie im Mittel 5,6 Fahrzeuge je Grundstück daneben und insgesamt 1,1 % zu hoch; 50 der 60 Grundstücke lagen innerhalb von 10 %. Die meisten dieser Labels entstanden mit Modellhilfe und übersehen selbst einige Fahrzeuge.",
        "Die Genauigkeit hängt vom Bild ab: Auf gröberen Bildern übersieht das Modell Fahrzeuge. Wie viele, steht auf der Seite zu Luftbildern.",
      ],
      fr: [
        "Sur 20 terrains de concessionnaires annotés à la main (2 813 véhicules, images à 10 cm), le comptage de l’application s’écartait en moyenne de 7,7 véhicules par terrain et était globalement 3,4 % trop haut ; 18 des 20 terrains étaient à moins de 10 % du comptage manuel. Le modèle avait vu 9 de ces terrains à l’entraînement ; sur de nouveaux terrains, l’erreur est donc sans doute un peu plus grande. Lors d’un test plus strict sur 60 terrains qu’aucun modèle n’a vus (8 006 véhicules), l’écart moyen était de 5,6 véhicules par terrain et le total 1,1 % trop haut ; 50 des 60 terrains étaient à moins de 10 %. La plupart de ces annotations ont été faites avec l’aide d’un modèle et manquent elles-mêmes quelques véhicules.",
        "La précision dépend de l’image : sur des images plus grossières, le modèle manque des véhicules. Combien, voir la page sur l’imagerie.",
      ],
    },
    more: { page: "imagery", label: { en: "Aerial imagery", de: "Luftbilder", fr: "Imagerie aérienne" } },
  },
  {
    id: "limitations",
    title: { en: "Limitations", de: "Grenzen", fr: "Limites" },
    body: {
      en: ["The count shows the vehicles on the capture date of the image, not today’s stock. Vehicles under roofs, carports or dense trees are invisible. The result is a screening estimate for underwriting triage, not an inventory count; you can add or remove vehicles on the map."],
      de: ["Die Zählung zeigt die Fahrzeuge am Aufnahmetag des Bildes, nicht den heutigen Bestand. Fahrzeuge unter Dächern, Carports oder dichten Bäumen sind unsichtbar. Das Ergebnis ist eine Screening-Schätzung für die Vorauswahl im Underwriting, keine Inventur; auf der Karte kannst du Fahrzeuge ergänzen oder entfernen."],
      fr: ["Le comptage montre les véhicules à la date de prise de vue, pas le stock actuel. Les véhicules sous des toits, carports ou arbres denses sont invisibles. Le résultat est une estimation de screening pour le tri en souscription, pas un inventaire ; vous pouvez ajouter ou retirer des véhicules sur la carte."],
    },
  },
  {
    id: "without-the-model",
    title: { en: "Without the model", de: "Ohne das Modell", fr: "Sans le modèle" },
    body: {
      en: ["Installers contain the model. If it is missing, the app offers to install it. Without it the app still runs: it estimates the exposure from the lot area and marks it as an estimate, but shows “no vehicle count” instead of a hail EAL until the model or a hand count supplies one. For a build from source, `npm run fetch:model` in desktop-app/ downloads the pinned model and checks its hash."],
      de: ["Die Installer enthalten das Modell. Fehlt es, bietet die App die Installation an. Ohne Modell läuft die App trotzdem: Sie schätzt die Exposure aus der Grundstücksfläche und markiert sie als Schätzung, zeigt aber „keine Fahrzeugzahl“ statt einer Hagel-EAL, bis das Modell oder eine Handzählung eine Zahl liefert. Bei einem Build aus dem Quellcode lädt `npm run fetch:model` in desktop-app/ das festgelegte Modell und prüft seinen Hash."],
      fr: ["Les installateurs contiennent le modèle. S’il manque, l’application propose de l’installer. Sans lui, l’application fonctionne quand même : elle estime l’exposition à partir de la surface du terrain et la signale comme estimation, mais affiche « aucun nombre de véhicules » au lieu d’une EAL grêle tant que le modèle ou un comptage manuel ne fournit pas de chiffre. Pour une compilation depuis les sources, `npm run fetch:model` dans desktop-app/ télécharge le modèle prévu et vérifie son empreinte."],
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
      ],
      de: [
        "Für jeden Standort vergleicht die App die Bilder, die sie bekommen kann: das amtliche Luftbild (Orthophoto) des Bundeslandes, in 15 Ländern mit 10–20 cm pro Pixel, und Esri World Imagery. Für die Fahrzeugzählung kommen nur Bilder mit 25 cm oder feiner in Frage; unter ihnen gewinnt das neueste, es sei denn, ein schärferes ist höchstens ein halbes Jahr älter.",
        "Das verwendete Bild, sein Aufnahmedatum und seine Auflösung werden mit jeder Zählung gespeichert und im Standortdetail und in der Kartenlegende angezeigt. Außerhalb Deutschlands und in Hamburg nimmt „Automatisch“ Esri.",
      ],
      fr: [
        "Pour chaque site, l’application compare les images disponibles : l’image aérienne officielle (orthophoto) du Land, disponible dans 15 Länder à 10–20 cm par pixel, et Esri World Imagery. Pour le comptage des véhicules, seules les images à 25 cm ou mieux sont retenues ; parmi elles, la plus récente l’emporte, sauf si une plus nette a au plus six mois de plus.",
        "L’image utilisée, sa date de prise de vue et sa résolution sont enregistrées avec chaque comptage et affichées dans le détail du site et la légende de la carte. Hors d’Allemagne et à Hambourg, « Automatique » utilise Esri.",
      ],
    },
  },
  {
    id: "esri-in-germany",
    title: { en: "What Esri shows in Germany", de: "Was Esri in Deutschland zeigt", fr: "Ce qu’Esri montre en Allemagne" },
    body: {
      en: [
        "We asked Esri for the image at 200 dealership locations across Germany (November 2026). At 100 of them Esri itself shows an official aerial image at 10–20 cm, mostly from 2020 or 2021. At the other 100 it only has images at 30–50 cm (51 of them at 50 cm), almost all satellite images, mostly from 2024 or 2025. These are mainly in Baden-Württemberg, Bavaria, Rhineland-Palatinate, Schleswig-Holstein, Mecklenburg-Western Pomerania, Saarland and parts of Saxony.",
        "With “Esri World Imagery”, about half of the locations are therefore counted on images of 30–50 cm, and the other half often on an aerial image that is several years old. At both, “Automatic” uses the state’s aerial image wherever it is newer or sharper.",
      ],
      de: [
        "Wir haben Esri an 200 Autohaus-Standorten in ganz Deutschland nach dem Bild gefragt (November 2026). An 100 davon zeigt Esri selbst ein amtliches Luftbild mit 10–20 cm, meist von 2020 oder 2021. An den anderen 100 hat Esri nur Bilder mit 30–50 cm (51 davon mit 50 cm), fast alle Satellitenbilder, meist von 2024 oder 2025. Sie liegen vor allem in Baden-Württemberg, Bayern, Rheinland-Pfalz, Schleswig-Holstein, Mecklenburg-Vorpommern, im Saarland und in Teilen Sachsens.",
        "Mit „Esri World Imagery“ wird also rund die Hälfte der Standorte auf Bildern mit 30–50 cm gezählt und die andere Hälfte oft auf einem mehrere Jahre alten Luftbild. „Automatisch“ nimmt an beiden das amtliche Luftbild des Landes, wo es neuer oder schärfer ist.",
      ],
      fr: [
        "Nous avons demandé à Esri l’image de 200 sites de concessionnaires dans toute l’Allemagne (novembre 2026). Sur 100 d’entre eux, Esri montre lui-même une image aérienne officielle à 10–20 cm, le plus souvent de 2020 ou 2021. Sur les 100 autres, il n’a que des images à 30–50 cm (dont 51 à 50 cm), presque toutes satellite, le plus souvent de 2024 ou 2025. Ils se trouvent surtout en Bade-Wurtemberg, Bavière, Rhénanie-Palatinat, Schleswig-Holstein, Mecklembourg-Poméranie-Occidentale, Sarre et dans une partie de la Saxe.",
        "Avec « Esri World Imagery », environ la moitié des sites est donc comptée sur des images à 30–50 cm, et l’autre moitié souvent sur une image aérienne vieille de plusieurs années. Dans les deux cas, « Automatique » utilise l’image aérienne du Land là où elle est plus récente ou plus nette.",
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
    "We took the 20 hand-labelled dealership lots (about 2,800 vehicles), made their 10 cm images coarser and let the app count again with the shipped model. The table compares each resolution with the count on the 10 cm image and with the hand count.",
    "Fewer vehicles mean a lower EAL for the location. The share of lots within 10 % of the hand count shows how reliable a single location is. The measurement simulates a coarser image; real satellite images are also taken at an angle and on another day, so their counts can differ more.",
  ],
  de: [
    "Wir haben die 20 von Hand gelabelten Autohaus-Grundstücke (rund 2.800 Fahrzeuge) von 10 cm künstlich vergröbert und die App mit dem ausgelieferten Modell erneut zählen lassen. Die Tabelle vergleicht jede Auflösung mit der Zählung auf dem 10-cm-Bild und mit der Handzählung.",
    "Weniger Fahrzeuge bedeuten eine niedrigere EAL für den Standort. Der Anteil der Grundstücke innerhalb von 10 % der Handzählung zeigt, wie verlässlich ein einzelner Standort ist. Die Messung simuliert ein gröberes Bild; echte Satellitenbilder sind zusätzlich schräg und an einem anderen Tag aufgenommen, ihre Zählung kann daher stärker abweichen.",
  ],
  fr: [
    "Nous avons pris les 20 terrains de concessionnaires annotés à la main (environ 2 800 véhicules), rendu leurs images de 10 cm plus grossières et laissé l’application compter à nouveau avec le modèle livré. Le tableau compare chaque résolution au comptage sur l’image de 10 cm et au comptage manuel.",
    "Moins de véhicules signifie une EAL plus basse pour le site. La part des terrains à moins de 10 % du comptage manuel montre la fiabilité d’un site isolé. La mesure simule une image plus grossière ; les vraies images satellite sont en plus prises en oblique et à une autre date, leur comptage peut donc s’écarter davantage.",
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
      en: ["20 lots are few, and the model had seen 9 of them in training. The Esri sample asked for one point per location. Esri and the state services change their images over time; the app always reads the current capture date."],
      de: ["20 Grundstücke sind wenige, und 9 davon kannte das Modell aus dem Training. Die Esri-Stichprobe fragte einen Punkt je Standort ab. Esri und die Landesdienste tauschen ihre Bilder mit der Zeit aus; die App liest immer das aktuelle Aufnahmedatum."],
      fr: ["20 terrains, c’est peu, et le modèle en avait vu 9 à l’entraînement. L’échantillon Esri portait sur un point par site. Esri et les services régionaux remplacent leurs images au fil du temps ; l’application lit toujours la date de prise de vue actuelle."],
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
