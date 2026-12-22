import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { shotImage } from "@/components/screenshot";
import { type Localized, useLang } from "@/lib/i18n";
import { useDark } from "@/lib/theme";
import { cn } from "@/lib/utils";

/**
 * One part of the app, in the page: the web demo (desktop-app/src/demo,
 * built into ./demo/) runs a scene of the real interface (the map, the lot
 * outline, the vehicle count or the hail calculation) on recorded answers
 * for three sample sites. It is usable at once and stays in its frame; the
 * scenes further down load when they come near the screen. Until a scene has
 * loaded, its screenshot stands in for it. The panels say how high they are,
 * and their frame follows; the map keeps its shape (on phones without the
 * list, where one finger scrolls the page and two move the map).
 */
export type Scene = "map" | "boundary" | "vehicles" | "hail";

/** Height of a panel until it says its own: phone, wider screen (px). */
const HEIGHT: Record<Exclude<Scene, "map">, readonly [number, number]> = {
  boundary: [489, 485],
  vehicles: [536, 536],
  hail: [366, 330],
};
const T: Localized<{ frame: string; note: string }> = {
  en: {
    frame: "Live demo of Dealership Risk Mapping",
    note: "Try it: parts of the real app with recorded data for three sample dealerships. Nothing is sent anywhere, and changes are gone on reload.",
  },
  de: {
    frame: "Live-Demo von Dealership Risk Mapping",
    note: "Zum Ausprobieren: Teile der echten App mit aufgezeichneten Daten für drei Beispiel-Autohäuser. Es wird nichts übertragen, und Änderungen sind nach dem Neuladen weg.",
  },
  fr: {
    frame: "Démo en direct de Dealership Risk Mapping",
    note: "À essayer : des parties de la vraie application avec des données enregistrées pour trois concessions d’exemple. Rien n’est envoyé et les modifications disparaissent au rechargement.",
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
  const poster = shotImage(scene, lang, dark);
  const src = `./demo/?scene=${scene}&lang=${lang}&theme=${dark ? "dark" : "light"}`;
  // The scene says when it shows its sites; a new language or colour scheme
  // reloads it, and the screenshot shows again until then.
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const ready = loaded === src;
  const phone = usePhone();
  useEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      if (event.origin !== location.origin) return;
      if (event.source !== frame.current?.contentWindow) return;
      const data = event.data as { type?: unknown; height?: unknown } | null;
      if (data?.type === "drm-demo-ready") setLoaded(src);
      if (data?.type === "drm-demo-size" && typeof data.height === "number")
        setHeight(Math.min(Math.max(data.height, 200), 2000));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [src]);

  return (
    <div className="flex flex-col gap-3">
      <div
        className={cn(
          "bg-card relative overflow-hidden rounded-xl border shadow-sm",
          scene === "map" && "aspect-[4/5] sm:aspect-[16/10]",
        )}
        style={
          scene === "map"
            ? undefined
            : // The border is part of the box.
              { height: (height ?? HEIGHT[scene][phone ? 0 : 1]) + 2 }
        }
      >
        <img
          src={poster}
          alt=""
          aria-hidden
          fetchPriority={scene === "map" ? "high" : "auto"}
          loading={scene === "map" ? "eager" : "lazy"}
          decoding="async"
          className={cn(
            "absolute inset-x-0 top-0 w-full transition-opacity duration-300",
            scene === "map" ? "h-full object-cover" : "h-auto",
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
      {note && (
        <p className="text-muted-foreground max-w-3xl text-sm text-pretty">
          {t.note}
        </p>
      )}
    </div>
  );
}
