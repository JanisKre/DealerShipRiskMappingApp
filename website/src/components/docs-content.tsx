import { ExternalLink } from "lucide-react";
import { A, H2 } from "@/components/docs-blocks";
import { AI_PAGE, IT_PAGE, PRIVACY_PAGE } from "@/components/docs-admin";
import {
  DETECTION_PAGE,
  GLOSSARY_PAGE,
  IMAGERY_PAGE,
  SETTINGS_PAGE,
} from "@/components/docs-guide";
import { HAIL_MODEL_PAGE, HAIL_SCENARIOS_PAGE } from "@/components/docs-hail";
import { IMPORT_PAGE } from "@/components/docs-import";
import {
  BOUNDARIES_PAGE,
  REPORTS_PAGE,
  REVIEW_PAGE,
} from "@/components/docs-portfolio";
import { STOCK_PAGE } from "@/components/docs-stock";
import { CodeBlock } from "@/components/code-block";
import { DownloadCards, UnsignedBuildNotes } from "@/components/download";
import type { DocSlug } from "@/lib/docs-pages";
import type { Lang, Localized } from "@/lib/i18n";
import { RELEASES_URL, repoFile, sitePath } from "@/lib/site";

const BUILD_COMMANDS = (comment: string): string => `git clone https://github.com/JanisKre/DealerShipRiskMappingApp.git
cd DealerShipRiskMappingApp/desktop-app
npm ci
npm run rebuild
npm run dev
# ${comment}
npm run dist`;

const INSTALLATION: Localized<React.ReactNode> = {
  en: (
    <>
      <p>
        Installers are built from the repository by the tag-driven release
        workflow and ship with SHA-256 checksums, a CycloneDX SBOM and build
        provenance.
      </p>
      <DownloadCards />
      <p className="text-muted-foreground">
        Linux: build an AppImage from source (see{" "}
        <A href={sitePath("installation", "build")}>Build from source</A>).
        Older versions, checksums and SBOMs are on the{" "}
        <A href={RELEASES_URL}>releases page</A>. For central rollout the
        releases also carry a .pkg (macOS) and an .msi (Windows); see{" "}
        <A href={sitePath("installation", "it-admin")}>IT rollout and policy</A>.
      </p>
      <H2 id="unsigned-builds">Opening an unsigned build</H2>
      <p>
        Builds are not code-signed yet (no paid developer certificate), so the
        operating system warns on first launch.
      </p>
      <UnsignedBuildNotes />
      <H2 id="updates">Updates</H2>
      <p className="text-muted-foreground">
        The app checks this repository’s releases at start-up and once a day.
        Windows downloads an update in the background and installs it on the
        next restart; on macOS the app links to the release page. Switch the
        check off under Settings → General → App &amp; support if your
        organisation rolls out versions itself.
      </p>
    </>
  ),
  de: (
    <>
      <p>
        Die Installer entstehen im Repository über den tag-gesteuerten
        Release-Workflow und enthalten SHA-256-Prüfsummen, eine CycloneDX-SBOM
        und Build-Provenienz.
      </p>
      <DownloadCards />
      <p className="text-muted-foreground">
        Linux: Baue ein AppImage aus dem Quellcode (siehe{" "}
        <A href={sitePath("installation", "build")}>Aus dem Quellcode bauen</A>).
        Ältere Versionen, Prüfsummen und SBOMs findest du auf der{" "}
        <A href={RELEASES_URL}>Releases-Seite</A>. Für die zentrale Verteilung
        enthalten die Releases außerdem ein .pkg (macOS) und ein .msi
        (Windows); siehe{" "}
        <A href={sitePath("installation", "it-admin")}>IT-Verteilung und Richtlinie</A>.
      </p>
      <H2 id="unsigned-builds">Unsignierten Build öffnen</H2>
      <p>
        Die Builds sind noch nicht code-signiert (kein kostenpflichtiges
        Entwicklerzertifikat), deshalb warnt das Betriebssystem beim ersten
        Start.
      </p>
      <UnsignedBuildNotes />
      <H2 id="updates">Updates</H2>
      <p className="text-muted-foreground">
        Die App prüft beim Start und einmal täglich die Releases dieses
        Repositorys. Unter Windows lädt sie ein Update im Hintergrund und
        installiert es beim nächsten Neustart; unter macOS verlinkt sie die
        Releases-Seite. Abschalten lässt sich die Prüfung unter Einstellungen
        → Allgemein → App &amp; Support, falls deine Organisation Versionen
        selbst verteilt.
      </p>
    </>
  ),
  fr: (
    <>
      <p>
        Les installateurs sont générés depuis le dépôt par le workflow de
        publication déclenché par tag et fournis avec des sommes de contrôle
        SHA-256, un SBOM CycloneDX et une attestation de provenance.
      </p>
      <DownloadCards />
      <p className="text-muted-foreground">
        Linux : compilez une AppImage depuis les sources (voir{" "}
        <A href={sitePath("installation", "build")}>Compiler depuis les sources</A>).
        Les anciennes versions, sommes de contrôle et SBOM se trouvent sur la{" "}
        <A href={RELEASES_URL}>page des versions</A>. Pour un déploiement
        centralisé, les versions contiennent aussi un .pkg (macOS) et un .msi
        (Windows) ; voir{" "}
        <A href={sitePath("installation", "it-admin")}>
          Déploiement et politique informatique
        </A>
        .
      </p>
      <H2 id="unsigned-builds">Ouvrir une version non signée</H2>
      <p>
        Les versions ne sont pas encore signées (pas de certificat de
        développeur payant), le système d’exploitation affiche donc un
        avertissement au premier lancement.
      </p>
      <UnsignedBuildNotes />
      <H2 id="updates">Mises à jour</H2>
      <p className="text-muted-foreground">
        L’application consulte les versions de ce dépôt au démarrage puis une
        fois par jour. Sous Windows, elle télécharge la mise à jour en
        arrière-plan et l’installe au prochain redémarrage ; sous macOS, elle
        renvoie vers la page des versions. Désactivez la vérification dans
        Paramètres → Général → Application et support si votre organisation
        déploie elle-même les versions.
      </p>
    </>
  ),
};

const QUICK_START: Localized<{ title: string; text: React.ReactNode }[]> = {
  en: [
    {
      title: "Install",
      text: (
        <>
          Download the installer for your platform and follow the notes for
          unsigned builds on the{" "}
          <A href={sitePath("quick-start", "installation")}>installation page</A>.
          The installer includes the vehicle detection model; nothing else
          needs to be set up, and the app works without AI.
        </>
      ),
    },
    {
      title: "Import your portfolio",
      text: (
        <>
          Load a CSV or Excel file, or add single locations by address. A
          preview shows every row before the import; see the{" "}
          <A href={sitePath("quick-start", "import-format")}>import format</A>.
          To try the app first, pick the sample data offered in the empty
          location list: 10 to 500 real dealerships, included in the app.
        </>
      ),
    },
    {
      title: "Run the analysis",
      text: "For every location the app finds the lot boundary, counts the vehicles on the aerial image, looks up the hail zone and calculates the hail EAL. The analysis runs in the background; you can stop it and continue later.",
    },
    {
      title: "Work through the review",
      text: (
        <>
          “Review (n)” lists what a person should look at, mostly lot
          boundaries: confirm the outline, pick another suggestion or correct
          it on the map. See{" "}
          <A href={sitePath("quick-start", "boundaries")}>Lot boundaries</A> and{" "}
          <A href={sitePath("quick-start", "review")}>Review and status</A>.
        </>
      ),
    },
    {
      title: "Read the results",
      text: (
        <>
          Explore the map and the dashboard, and open a location to see how
          its figure was calculated, with sources, confidence and limitations.
          Enter deductible and maximum indemnity for net figures, and check
          accumulations and{" "}
          <A href={sitePath("quick-start", "hail-scenarios")}>hail scenarios</A>.
        </>
      ),
    },
    {
      title: "Share",
      text: (
        <>
          Export the portfolio as PDF, Excel or CSV, write site reports, or
          pass on a .drm portfolio file. See{" "}
          <A href={sitePath("quick-start", "reports")}>Reports and exports</A>.
        </>
      ),
    },
  ],
  de: [
    {
      title: "Installieren",
      text: (
        <>
          Lade den Installer für deine Plattform herunter und folge den
          Hinweisen zu unsignierten Builds auf der{" "}
          <A href={sitePath("quick-start", "installation")}>Installationsseite</A>.
          Der Installer enthält das Modell zur Fahrzeugerkennung; sonst ist
          nichts einzurichten, und die App funktioniert ohne KI.
        </>
      ),
    },
    {
      title: "Portfolio importieren",
      text: (
        <>
          Lade eine CSV- oder Excel-Datei oder füge einzelne Standorte per
          Adresse hinzu. Eine Vorschau zeigt jede Zeile vor dem Import; siehe{" "}
          <A href={sitePath("quick-start", "import-format")}>Importformat</A>.
          Zum Ausprobieren nimmst du die Beispieldaten, die die leere
          Standortliste anbietet: 10 bis 500 echte Autohäuser, in der App
          enthalten.
        </>
      ),
    },
    {
      title: "Analyse starten",
      text: "Für jeden Standort findet die App die Grundstücksgrenze, zählt die Fahrzeuge im Luftbild, ermittelt die Hagelzone und berechnet die Hagel-EAL. Die Analyse läuft im Hintergrund; du kannst sie stoppen und später fortsetzen.",
    },
    {
      title: "Prüfliste durchgehen",
      text: (
        <>
          „Prüfen (n)“ führt auf, was sich ein Mensch ansehen sollte, meist
          Grundstücksgrenzen: Grenze bestätigen, einen anderen Vorschlag
          wählen oder sie auf der Karte korrigieren. Siehe{" "}
          <A href={sitePath("quick-start", "boundaries")}>Grundstücksgrenzen</A>{" "}
          und <A href={sitePath("quick-start", "review")}>Prüfen und Status</A>.
        </>
      ),
    },
    {
      title: "Ergebnisse lesen",
      text: (
        <>
          Erkunde Karte und Dashboard und öffne einen Standort, um zu sehen,
          wie sein Wert berechnet wurde, mit Quellen, Konfidenz und Grenzen.
          Trage Selbstbehalt und Höchstentschädigung für Nettowerte ein und
          prüfe Kumulationen und{" "}
          <A href={sitePath("quick-start", "hail-scenarios")}>Hagelszenarien</A>.
        </>
      ),
    },
    {
      title: "Weitergeben",
      text: (
        <>
          Exportiere das Portfolio als PDF, Excel oder CSV, schreibe
          Standortberichte oder gib eine .drm-Portfoliodatei weiter. Siehe{" "}
          <A href={sitePath("quick-start", "reports")}>Berichte und Exporte</A>.
        </>
      ),
    },
  ],
  fr: [
    {
      title: "Installer",
      text: (
        <>
          Téléchargez l’installateur pour votre plateforme et suivez les notes
          sur les versions non signées de la{" "}
          <A href={sitePath("quick-start", "installation")}>page d’installation</A>.
          L’installateur contient le modèle de détection des véhicules ; rien
          d’autre n’est à configurer, et l’application fonctionne sans IA.
        </>
      ),
    },
    {
      title: "Importer le portefeuille",
      text: (
        <>
          Chargez un fichier CSV ou Excel, ou ajoutez des sites un par un par
          adresse. Un aperçu montre chaque ligne avant l’import ; voir le{" "}
          <A href={sitePath("quick-start", "import-format")}>format d’import</A>.
          Pour un essai, prenez les données d’exemple proposées dans la liste
          de sites vide : 10 à 500 vraies concessions, incluses dans
          l’application.
        </>
      ),
    },
    {
      title: "Lancer l’analyse",
      text: "Pour chaque site, l’application trouve la limite du terrain, compte les véhicules sur l’image aérienne, détermine la zone de grêle et calcule l’EAL grêle. L’analyse s’exécute en arrière-plan ; vous pouvez l’arrêter et la reprendre plus tard.",
    },
    {
      title: "Parcourir la file de vérification",
      text: (
        <>
          « Vérifier (n) » liste ce qu’une personne devrait regarder, le plus
          souvent des limites de terrain : confirmer le contour, choisir une
          autre proposition ou le corriger sur la carte. Voir{" "}
          <A href={sitePath("quick-start", "boundaries")}>Limites de terrain</A>{" "}
          et <A href={sitePath("quick-start", "review")}>Vérification et statut</A>.
        </>
      ),
    },
    {
      title: "Lire les résultats",
      text: (
        <>
          Explorez la carte et le tableau de bord, et ouvrez un site pour voir
          comment son chiffre a été calculé, avec sources, confiance et
          limites. Saisissez franchise et indemnité maximale pour les chiffres
          nets, et examinez les cumuls et les{" "}
          <A href={sitePath("quick-start", "hail-scenarios")}>scénarios de grêle</A>.
        </>
      ),
    },
    {
      title: "Partager",
      text: (
        <>
          Exportez le portefeuille en PDF, Excel ou CSV, rédigez des rapports
          de site ou transmettez un fichier de portefeuille .drm. Voir{" "}
          <A href={sitePath("quick-start", "reports")}>Rapports et exports</A>.
        </>
      ),
    },
  ],
};

const BUILD: Localized<React.ReactNode> = {
  en: (
    <>
      <p>
        Requires Node.js 22 or newer. Native modules are rebuilt against
        Electron's ABI.
      </p>
      <CodeBlock code={BUILD_COMMANDS("Installers for the current OS (macOS: dmg, pkg · Windows: exe, msi · Linux: AppImage)")} />
      <p className="text-muted-foreground">
        The vehicle detection model is not part of the repository.{" "}
        <code>npm run fetch:model</code> downloads the pinned model and checks
        its hash; see{" "}
        <A href={sitePath("build", "detection-model")}>Vehicle detection</A>.
      </p>
    </>
  ),
  de: (
    <>
      <p>
        Benötigt Node.js 22 oder neuer. Native Module werden gegen die ABI von
        Electron neu gebaut.
      </p>
      <CodeBlock code={BUILD_COMMANDS("Installer für das aktuelle Betriebssystem (macOS: dmg, pkg · Windows: exe, msi · Linux: AppImage)")} />
      <p className="text-muted-foreground">
        Das Modell zur Fahrzeugerkennung ist nicht im Repository.{" "}
        <code>npm run fetch:model</code> lädt das festgelegte Modell und prüft
        seinen Hash; siehe{" "}
        <A href={sitePath("build", "detection-model")}>Fahrzeugerkennung</A>.
      </p>
    </>
  ),
  fr: (
    <>
      <p>
        Nécessite Node.js 22 ou plus récent. Les modules natifs sont recompilés
        pour l’ABI d’Electron.
      </p>
      <CodeBlock code={BUILD_COMMANDS("Installateurs pour le système actuel (macOS : dmg, pkg · Windows : exe, msi · Linux : AppImage)")} />
      <p className="text-muted-foreground">
        Le modèle de détection des véhicules ne fait pas partie du dépôt.{" "}
        <code>npm run fetch:model</code> télécharge le modèle prévu et vérifie
        son empreinte ; voir{" "}
        <A href={sitePath("build", "detection-model")}>Détection des véhicules</A>.
      </p>
    </>
  ),
};

const FURTHER_READING: { path: string; text: Localized }[] = [
  {
    path: "ARCHITECTURE.md",
    text: {
      en: "Architecture and the 3-process model",
      de: "Architektur und das 3-Prozess-Modell",
      fr: "Architecture et modèle à 3 processus",
    },
  },
  {
    path: "docs/risk-model.md",
    text: {
      en: "Risk model, formulas and default parameters",
      de: "Risikomodell, Formeln und Standardparameter",
      fr: "Modèle de risque, formules et paramètres par défaut",
    },
  },
  {
    path: "docs/admin-guide.md",
    text: {
      en: "Administrator guide: rollout, policy file, proxy, backup",
      de: "Admin-Handbuch: Verteilung, Richtliniendatei, Proxy, Backup",
      fr: "Guide d’administration : déploiement, politique, proxy, sauvegarde",
    },
  },
  {
    path: "docs/boundary-model.md",
    text: {
      en: "How lot boundaries are detected",
      de: "Wie Grundstücksgrenzen erkannt werden",
      fr: "Comment les limites de parcelle sont détectées",
    },
  },
  {
    path: "docs/boundary-editing.md",
    text: {
      en: "Editing boundaries: points, parcels and addresses",
      de: "Grenzen bearbeiten: Punkte, Flurstücke und Adressen",
      fr: "Modifier les limites : points, parcelles et adresses",
    },
  },
  {
    path: "docs/stock-over-time.md",
    text: {
      en: "Stock over time: the image series of a site",
      de: "Bestand über die Zeit: die Bildreihe eines Standorts",
      fr: "Stock dans le temps : la série d’images d’un site",
    },
  },
  {
    path: "docs/detection-benchmark.md",
    text: {
      en: "Vehicle detection: models, measurements and the evaluation protocol",
      de: "Fahrzeugerkennung: Modelle, Messungen und das Prüfprotokoll",
      fr: "Détection des véhicules : modèles, mesures et protocole d’évaluation",
    },
  },
  {
    path: "docs/cadastre-overlay.md",
    text: {
      en: "Parcel overlay and cadastre coverage per state",
      de: "Flurstücks-Overlay und Katasterabdeckung je Land",
      fr: "Calque des parcelles et couverture cadastrale par Land",
    },
  },
  {
    path: "docs/official-buildings.md",
    text: {
      en: "Official building footprints in the roof mask",
      de: "Amtliche Gebäudeumrisse in der Dachmaske",
      fr: "Emprises officielles des bâtiments dans le masque des toits",
    },
  },
  {
    path: "docs/ai-dashboards.md",
    text: {
      en: "AI dashboards from the chat (A2UI)",
      de: "KI-Dashboards aus dem Chat (A2UI)",
      fr: "Tableaux de bord IA depuis le chat (A2UI)",
    },
  },
  {
    path: "docs/ai-features.md",
    text: {
      en: "Optional AI features on top of fixed functions",
      de: "Optionale KI-Funktionen auf festen Funktionen",
      fr: "Fonctions IA facultatives sur des fonctions fixes",
    },
  },
  {
    path: "docs/site-questions.md",
    text: {
      en: "Site questions on the aerial image",
      de: "Standort-Fragen am Luftbild",
      fr: "Questions sur le site à partir de l’image aérienne",
    },
  },
  {
    path: "docs/agent-protocols.md",
    text: {
      en: "Access for other AI tools (MCP, A2A, AG-UI)",
      de: "Zugriff für andere KI-Werkzeuge (MCP, A2A, AG-UI)",
      fr: "Accès pour d’autres outils d’IA (MCP, A2A, AG-UI)",
    },
  },
  {
    path: "docs/data-protection.md",
    text: {
      en: "Data protection template for organisations (not legal advice)",
      de: "Datenschutz-Vorlage für Organisationen (keine Rechtsberatung)",
      fr: "Modèle de protection des données pour les organisations (pas un avis juridique)",
    },
  },
  {
    path: "docs/local-overpass.md",
    text: {
      en: "Running your own Overpass server",
      de: "Einen eigenen Overpass-Server betreiben",
      fr: "Utiliser son propre serveur Overpass",
    },
  },
  {
    path: "docs/accessibility.md",
    text: {
      en: "Accessibility checks (WCAG 2.2 AA)",
      de: "Barrierefreiheitsprüfungen (WCAG 2.2 AA)",
      fr: "Contrôles d’accessibilité (WCAG 2.2 AA)",
    },
  },
  {
    path: "docs/imagery-sources.md",
    text: {
      en: "Aerial imagery sources and licences",
      de: "Luftbildquellen und Lizenzen",
      fr: "Sources d’images aériennes et licences",
    },
  },
  {
    path: "PRIVACY.md",
    text: {
      en: "Privacy policy and external services",
      de: "Datenschutzerklärung und externe Dienste",
      fr: "Politique de confidentialité et services externes",
    },
  },
  {
    path: "SECURITY.md",
    text: {
      en: "Reporting a vulnerability",
      de: "Sicherheitslücken melden",
      fr: "Signaler une vulnérabilité",
    },
  },
  {
    path: "CONTRIBUTING.md",
    text: {
      en: "Development workflow and conventions",
      de: "Entwicklungsablauf und Konventionen",
      fr: "Processus de développement et conventions",
    },
  },
  {
    path: "CHANGELOG.md",
    text: {
      en: "Version history",
      de: "Versionsverlauf",
      fr: "Historique des versions",
    },
  },
];

const FURTHER_READING_NOTE: Localized = {
  en: "",
  de: "Die Dokumente im Repository sind auf Englisch.",
  fr: "Les documents du dépôt sont en anglais.",
};

/** Body of each docs page per language; the layout adds title and pager. */
export const DOC_CONTENT: Record<DocSlug, Localized<React.ReactNode>> = {
  installation: INSTALLATION,
  "quick-start": {
    en: <Steps steps={QUICK_START.en} />,
    de: <Steps steps={QUICK_START.de} />,
    fr: <Steps steps={QUICK_START.fr} />,
  },
  "import-format": IMPORT_PAGE,
  settings: SETTINGS_PAGE,
  glossary: GLOSSARY_PAGE,
  boundaries: BOUNDARIES_PAGE,
  review: REVIEW_PAGE,
  reports: REPORTS_PAGE,
  imagery: IMAGERY_PAGE,
  "detection-model": DETECTION_PAGE,
  "stock-over-time": STOCK_PAGE,
  "hail-model": HAIL_MODEL_PAGE,
  "hail-scenarios": HAIL_SCENARIOS_PAGE,
  "ai-memo": AI_PAGE,
  privacy: PRIVACY_PAGE,
  "it-admin": IT_PAGE,
  build: BUILD,
  "further-reading": {
    en: <ReadingList lang="en" />,
    de: <ReadingList lang="de" />,
    fr: <ReadingList lang="fr" />,
  },
};

function Steps({
  steps,
}: {
  steps: { title: string; text: React.ReactNode }[];
}): React.JSX.Element {
  return (
    <ol className="space-y-6">
      {steps.map((step, i) => (
        <li key={step.title} className="flex gap-4">
          <span className="bg-primary text-primary-foreground flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold">
            {i + 1}
          </span>
          <div>
            <h2 className="font-medium">{step.title}</h2>
            <p className="text-muted-foreground mt-1">{step.text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function ReadingList({ lang }: { lang: Lang }): React.JSX.Element {
  return (
    <>
      {FURTHER_READING_NOTE[lang] && (
        <p className="text-muted-foreground">{FURTHER_READING_NOTE[lang]}</p>
      )}
      <ul className="divide-y rounded-lg border">
        {FURTHER_READING.map((doc) => (
          <li key={doc.path}>
            <a
              href={repoFile(doc.path)}
              className="hover:bg-muted/60 flex items-center justify-between gap-4 px-4 py-3 text-sm transition-colors"
            >
              <span>
                <span className="font-medium">{doc.path}</span>
                <span className="text-muted-foreground"> · {doc.text[lang]}</span>
              </span>
              <ExternalLink className="text-muted-foreground size-4 shrink-0" />
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
