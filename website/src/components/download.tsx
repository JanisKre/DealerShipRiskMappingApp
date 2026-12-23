import { ArrowRight, Download as DownloadIcon, Laptop, Monitor } from "lucide-react";
import { CodeBlock } from "@/components/code-block";
import { Section } from "@/components/section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { type Localized, useLang } from "@/lib/i18n";
import {
  DOWNLOADS,
  detectPlatform,
  MAC_QUARANTINE_COMMAND,
  MAC_VERIFY_COMMAND,
  RELEASES_URL,
  sitePath,
  WINDOWS_SUMS_URL,
  WINDOWS_VERIFY_COMMAND,
} from "@/lib/site";

const T: Localized<{
  recommended: string;
  download: string;
  title: string;
  unsigned: string;
  releases: string;
}> = {
  en: {
    recommended: "Recommended",
    download: "Download",
    title: "Get the desktop app",
    unsigned: "Opening an unsigned build",
    releases: "All releases",
  },
  de: {
    recommended: "Empfohlen",
    download: "Download",
    title: "Desktop-App herunterladen",
    unsigned: "Unsignierten Build öffnen",
    releases: "Alle Releases",
  },
  fr: {
    recommended: "Recommandé",
    download: "Télécharger",
    title: "Obtenir l’application",
    unsigned: "Ouvrir une version non signée",
    releases: "Toutes les versions",
  },
};

/** One card per installer; the platform detected from the browser is highlighted. */
export function DownloadCards(): React.JSX.Element {
  const lang = useLang();
  const t = T[lang];
  const detected = detectPlatform(navigator.userAgent);

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {DOWNLOADS.map((d) => {
        const Icon = d.os === "macOS" ? Laptop : Monitor;
        const recommended = d.platform === detected;
        return (
          <Card
            key={d.platform}
            className={recommended ? "border-primary ring-primary/20 ring-4" : undefined}
          >
            <CardHeader className="flex-1">
              <div className="flex items-center justify-between">
                <Icon className="text-muted-foreground size-6" />
                {recommended && <Badge>{t.recommended}</Badge>}
              </div>
              <CardTitle className="mt-3 text-lg">
                {d.os} <span className="text-muted-foreground font-normal">· {d.label}</span>
              </CardTitle>
              <CardDescription>{d.detail[lang]}</CardDescription>
            </CardHeader>
            <CardFooter>
              <Button
                className="w-full"
                variant={recommended ? "default" : "outline"}
                asChild
              >
                <a href={d.href}>
                  <DownloadIcon />
                  {t.download}
                </a>
              </Button>
            </CardFooter>
          </Card>
        );
      })}
    </div>
  );
}

export function Download(): React.JSX.Element {
  const t = T[useLang()];
  return (
    <Section id="download" title={t.title} className="bg-muted/40">
      <DownloadCards />
      <div className="text-muted-foreground mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <a
          href={sitePath("home", "installation", "#unsigned-builds")}
          className="hover:text-foreground inline-flex items-center gap-1"
        >
          {t.unsigned} <ArrowRight className="size-3.5" />
        </a>
        <a href={RELEASES_URL} className="hover:text-foreground inline-flex items-center gap-1">
          {t.releases} <ArrowRight className="size-3.5" />
        </a>
      </div>
    </Section>
  );
}

const SUMS_LINK = "text-primary underline-offset-4 hover:underline";

const NOTES: Localized<{
  macVerify: React.ReactNode;
  mac: React.ReactNode;
  windowsVerify: React.ReactNode;
  windows: React.ReactNode;
}> = {
  en: {
    macVerify: (
      <>
        First check the download in Terminal. The last line must say{" "}
        <strong className="text-foreground">OK</strong>; otherwise do not open
        the file.
      </>
    ),
    mac: (
      <>
        Current macOS reports unsigned apps as{" "}
        <strong className="text-foreground">“damaged”</strong>, and right-click →
        Open no longer offers a bypass. Drag the app into{" "}
        <strong className="text-foreground">Applications</strong>, clear the
        quarantine flag in Terminal, then open it normally:
      </>
    ),
    windowsVerify: (
      <>
        First check the download in PowerShell. The hash must be the one for
        this file in{" "}
        <a href={WINDOWS_SUMS_URL} className={SUMS_LINK}>
          SHA256SUMS-windows-2022.txt
        </a>
        . Otherwise do not open the file.
      </>
    ),
    windows: (
      <>
        SmartScreen may warn about an{" "}
        <strong className="text-foreground">“Unknown publisher”</strong>. Click{" "}
        <strong className="text-foreground">More info → Run anyway</strong>.
        Windows signing through the SignPath Foundation is being set up.
      </>
    ),
  },
  de: {
    macVerify: (
      <>
        Prüfe zuerst den Download im Terminal. In der letzten Zeile muss{" "}
        <strong className="text-foreground">OK</strong> stehen; sonst öffne die
        Datei nicht.
      </>
    ),
    mac: (
      <>
        Aktuelle macOS-Versionen melden unsignierte Apps als{" "}
        <strong className="text-foreground">„beschädigt“</strong>, und
        Rechtsklick → Öffnen hilft nicht mehr. Ziehe die App in den Ordner{" "}
        <strong className="text-foreground">Programme</strong>, entferne im
        Terminal das Quarantäne-Flag und öffne sie dann ganz normal:
      </>
    ),
    windowsVerify: (
      <>
        Prüfe zuerst den Download in der PowerShell. Der Hash muss mit dem
        Eintrag dieser Datei in{" "}
        <a href={WINDOWS_SUMS_URL} className={SUMS_LINK}>
          SHA256SUMS-windows-2022.txt
        </a>{" "}
        übereinstimmen; sonst öffne die Datei nicht.
      </>
    ),
    windows: (
      <>
        SmartScreen warnt eventuell vor einem{" "}
        <strong className="text-foreground">„Unbekannten Herausgeber“</strong>.
        Klicke auf{" "}
        <strong className="text-foreground">Weitere Informationen → Trotzdem ausführen</strong>.
        Die Windows-Signierung über die SignPath Foundation wird gerade
        eingerichtet.
      </>
    ),
  },
  fr: {
    macVerify: (
      <>
        Vérifiez d’abord le téléchargement dans le Terminal. La dernière ligne
        doit indiquer <strong className="text-foreground">OK</strong> ; sinon,
        n’ouvrez pas le fichier.
      </>
    ),
    mac: (
      <>
        Les versions récentes de macOS signalent les apps non signées comme{" "}
        <strong className="text-foreground">« endommagées »</strong>, et clic
        droit → Ouvrir ne permet plus de contourner l’alerte. Glissez l’app dans{" "}
        <strong className="text-foreground">Applications</strong>, supprimez
        l’attribut de quarantaine dans le Terminal, puis ouvrez-la normalement :
      </>
    ),
    windowsVerify: (
      <>
        Vérifiez d’abord le téléchargement dans PowerShell. L’empreinte doit
        être celle de ce fichier dans{" "}
        <a href={WINDOWS_SUMS_URL} className={SUMS_LINK}>
          SHA256SUMS-windows-2022.txt
        </a>{" "}
        ; sinon, n’ouvrez pas le fichier.
      </>
    ),
    windows: (
      <>
        SmartScreen peut afficher l’avertissement{" "}
        <strong className="text-foreground">« Éditeur inconnu »</strong>. Cliquez
        sur{" "}
        <strong className="text-foreground">Informations complémentaires → Exécuter quand même</strong>.
        La signature Windows via la SignPath Foundation est en cours de mise en
        place.
      </>
    ),
  },
};

export function UnsignedBuildNotes(): React.JSX.Element {
  const notes = NOTES[useLang()];
  const detected = detectPlatform(navigator.userAgent);

  return (
    <Tabs defaultValue={detected === "win-x64" ? "windows" : "macos"}>
      <TabsList>
        <TabsTrigger value="macos">macOS</TabsTrigger>
        <TabsTrigger value="windows">Windows</TabsTrigger>
      </TabsList>
      <TabsContent value="macos" className="mt-4 space-y-3">
        <p className="text-muted-foreground">{notes.macVerify}</p>
        <CodeBlock code={MAC_VERIFY_COMMAND} />
        <p className="text-muted-foreground">{notes.mac}</p>
        <CodeBlock code={MAC_QUARANTINE_COMMAND} />
      </TabsContent>
      <TabsContent value="windows" className="mt-4 space-y-3">
        <p className="text-muted-foreground">{notes.windowsVerify}</p>
        <CodeBlock code={WINDOWS_VERIFY_COMMAND} plain />
        <p className="text-muted-foreground">{notes.windows}</p>
      </TabsContent>
    </Tabs>
  );
}
