import type { i18n as I18n, TFunction } from "i18next";
import type { A2uiSurface, DefaultDashboardLabels } from "@shared/a2ui";

/**
 * Labels of the app's starter dashboard (built without AI). The template is
 * saved with the labels of the language it was made in; these helpers show
 * it in the current UI language instead.
 */
const LABEL_KEYS: Record<keyof DefaultDashboardLabels, string> = {
  title: "a2ui.template.title",
  count: "a2ui.measure.count",
  eal: "a2ui.measure.eal",
  exposure: "a2ui.measure.exposure",
  vehicles: "a2ui.measure.vehicles",
  byZone: "a2ui.template.byZone",
  topEal: "a2ui.template.topEal",
  table: "a2ui.template.table",
};

/** The starter template's labels in the current UI language. */
export function templateLabels(t: TFunction): DefaultDashboardLabels {
  const labels = {} as DefaultDashboardLabels;
  for (const [field, key] of Object.entries(LABEL_KEYS))
    labels[field as keyof DefaultDashboardLabels] = t(key);
  return labels;
}

function languages(i18n: I18n): string[] {
  return Object.keys(i18n.options.resources ?? {});
}

/** Every language's spelling of a template label → its current spelling. */
function labelMap(i18n: I18n, t: TFunction): Map<string, string> {
  const map = new Map<string, string>();
  for (const lng of languages(i18n)) {
    const fixed = i18n.getFixedT(lng);
    for (const key of Object.values(LABEL_KEYS)) map.set(fixed(key), t(key));
  }
  return map;
}

/**
 * Name of a saved dashboard for the tab row: the starter template's title
 * in any language reads in the current one; every other name (AI titles,
 * renamed tabs) stays as saved.
 */
export function dashboardDisplayName(
  name: string,
  i18n: I18n,
  t: TFunction,
): string {
  for (const lng of languages(i18n))
    if (name === i18n.getFixedT(lng)(LABEL_KEYS.title))
      return t(LABEL_KEYS.title);
  return name;
}

/** True when `name` is the starter template's title in some language. */
export function isTemplateName(name: string, i18n: I18n): boolean {
  return languages(i18n).some(
    (lng) => name === i18n.getFixedT(lng)(LABEL_KEYS.title),
  );
}

/**
 * The starter template in the current UI language. Only for a dashboard
 * still as the app built it (`prompt` empty); once the AI has changed it,
 * its titles are the model's and stay as saved.
 */
export function localizeTemplateSurface(
  surface: A2uiSurface,
  prompt: string,
  i18n: I18n,
  t: TFunction,
): A2uiSurface {
  if (prompt.trim()) return surface;
  const map = labelMap(i18n, t);
  const swap = (title: string): string => map.get(title) ?? title;
  return {
    ...surface,
    title: swap(surface.title),
    components: surface.components.map((component) =>
      "title" in component && typeof component.title === "string"
        ? { ...component, title: swap(component.title) }
        : component,
    ),
  };
}
