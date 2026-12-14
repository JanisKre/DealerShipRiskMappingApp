import { useSyncExternalStore } from "react";

// public/theme-init.js and the theme toggle set the `dark` class on <html>;
// components that need the scheme in JavaScript (image variants) read it here.
function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  return () => observer.disconnect();
}

export function useDark(): boolean {
  return useSyncExternalStore(subscribe, () =>
    document.documentElement.classList.contains("dark"),
  );
}
