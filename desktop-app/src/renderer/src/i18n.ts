import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import de from "./locales/de.json";
import en from "./locales/en.json";
import fr from "./locales/fr.json";

/**
 * i18next setup (de/en/fr). Resources are bundled statically (no backend).
 * The language is set at startup from the app settings (see App.tsx).
 * German is the default (the underwriting team works in German); English
 * stays the fallback for keys missing in a translation (e.g. fr).
 */
export const SUPPORTED_LANGUAGES = ["de", "en", "fr"] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];

void i18n.use(initReactI18next).init({
  resources: {
    de: { translation: de },
    en: { translation: en },
    fr: { translation: fr },
  },
  lng: "de",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
  returnNull: false,
});

/** The language the window shows now, for texts outside the locale files. */
export function currentLanguage(): Language {
  const language = i18n.language.slice(0, 2);
  return SUPPORTED_LANGUAGES.find((l) => l === language) ?? "en";
}

// Screen readers pick the pronunciation from <html lang>; keep it in step
// with the interface language instead of the static "de" in index.html.
function syncDocumentLanguage(lng: string): void {
  if (typeof document !== "undefined") document.documentElement.lang = lng;
}
syncDocumentLanguage(i18n.language);
i18n.on("languageChanged", syncDocumentLanguage);

export default i18n;
