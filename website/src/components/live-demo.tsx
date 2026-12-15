import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ExternalLink } from "lucide-react";
import { type Shot, shotImage } from "@/components/screenshot";
import { Button } from "@/components/ui/button";
import { type Localized, useLang } from "@/lib/i18n";
import { useDark } from "@/lib/theme";
import { cn } from "@/lib/utils";

/**
 * One part of the app, in the page: the web demo (desktop-app/src/demo,
 * built into ./demo/) runs a scene of the real interface (the map, the lot
 * outline, the vehicle count or the hail calculation) on recorded answers
 * for three sample sites. It is usable at once; the scenes further down load
 * when they come near the screen. Until a scene has loaded, its screenshot
 * stands in for it. On phones the map stays a screenshot that opens the map
 * scene on its own page: in the page, it is too small to use, and a finger
 * on it would move the map instead of the page.
 */
export type Scene = "map" | "boundary" | "vehicles" | "hail";

const POSTER: Record<Scene, Shot> = {
  map: "map",
  boundary: "boundary",
  vehicles: "vehicles",
  hail: "risk",
};
const T: Localized<{
  fullscreen: string;
  frame: string;
  note: string;
}> = {
  en: {
    fullscreen: "Open full screen",
    frame: "Live demo of Dealership Risk Mapping",
    note: "Web demo: parts of the real app with recorded data for three sample dealerships. Nothing is sent anywhere and changes are gone on reload. Your own portfolios, exports and the AI features need the installed app.",
  },
  de: {
    fullscreen: "Im Vollbild öffnen",
    frame: "Live-Demo von Dealership Risk Mapping",
    note: "Web-Demo: Teile der echten App mit aufgezeichneten Daten für drei Beispiel-Autohäuser. Es wird nichts übertragen, und Änderungen sind nach dem Neuladen weg. Eigene Portfolios, Exporte und die KI-Funktionen gibt es in der installierten App.",
  },
  fr: {
    fullscreen: "Ouvrir en plein écran",
    frame: "Démo en direct de Dealership Risk Mapping",
    note: "Démo web : des parties de la vraie application avec des données enregistrées pour trois concessions d’exemple. Rien n’est envoyé et les modifications disparaissent au rechargement. Vos propres portefeuilles, les exports et les fonctions d’IA sont dans l’application installée.",
  },
};

const PHONE = "(max-width: 639px)";

function usePhone(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(PHONE);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia(PHONE).matches,
  );
}

export function LiveDemo({
  scene,
  alt,
  note = false,
}: {
  scene: Scene;
  alt: string;
  /** Says below the frame what the demo is (once per page is enough). */
  note?: boolean;
}): React.JSX.Element {
  const lang = useLang();
  const dark = useDark();
  const t = T[lang];
  const poster = shotImage(POSTER[scene], lang, dark);
  const src = `./demo/?scene=${scene}&lang=${lang}&theme=${dark ? "dark" : "light"}`;
  // The scene says when it shows its sites; a new language or colour scheme
  // reloads it, and the screenshot shows again until then.
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const ready = loaded === src;
  const phone = usePhone();
  useEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      if (event.origin !== location.origin) return;
      if (event.source !== frame.current?.contentWindow) return;
      if ((event.data as { type?: unknown } | null)?.type === "drm-demo-ready")
        setLoaded(src);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [src]);

  const footer = (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
      {note ? (
        <p className="text-muted-foreground max-w-3xl text-sm text-pretty">
          {t.note}
        </p>
      ) : (
        <span />
      )}
      <Button variant="outline" size="sm" className="shrink-0" asChild>
        <a href={src} target="_blank" rel="noopener">
          <ExternalLink />
          {t.fullscreen}
        </a>
      </Button>
    </div>
  );

  if (scene === "map" && phone) {
    return (
      <div className="flex flex-col gap-3">
        <a
          href={src}
          className="bg-card focus-visible:ring-ring block overflow-hidden rounded-xl border shadow-sm outline-none focus-visible:ring-2"
        >
          <img
            src={poster.src}
            alt={alt}
            width={poster.width}
            height={poster.height}
            fetchPriority="high"
            decoding="async"
            className="block h-auto w-full"
          />
        </a>
        {footer}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        className={cn(
          "bg-card relative overflow-hidden rounded-xl border shadow-sm",
          // On phones a step's panel is narrow and long.
          scene === "map" ? "aspect-[16/10]" : "aspect-[3/5] sm:aspect-[4/3]",
        )}
      >
        <img
          src={poster.src}
          alt=""
          aria-hidden
          width={poster.width}
          height={poster.height}
          fetchPriority={scene === "map" ? "high" : "auto"}
          loading={scene === "map" ? "eager" : "lazy"}
          decoding="async"
          className={cn(
            "absolute inset-0 size-full object-cover object-top-left transition-opacity duration-300",
            ready && "opacity-0",
          )}
        />
        <iframe
          key={src}
          ref={frame}
          src={src}
          title={`${t.frame}: ${alt}`}
          loading={scene === "map" ? "eager" : "lazy"}
          // In case the signal never comes, the scene shows a little later.
          onLoad={() => window.setTimeout(() => setLoaded(src), 5000)}
          className={cn(
            "absolute inset-0 size-full transition-opacity duration-300",
            ready ? "opacity-100" : "opacity-0",
          )}
          referrerPolicy="no-referrer"
        />
      </div>
      {footer}
    </div>
  );
}
