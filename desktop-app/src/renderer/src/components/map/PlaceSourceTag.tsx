import { useTranslation } from "react-i18next";
import { Badge, badgeVariants } from "@renderer/components/ui/badge";
import { cn } from "@renderer/lib/utils";
import { portfolioName } from "@renderer/lib/portfolioName";
import { splitPlaceLabel } from "@renderer/lib/placeName";
import type { PlaceSuggestion } from "@shared/ipc-schema";

const SOURCE_LABEL = { osm: "OSM", overture: "Overture" } as const;

/**
 * Small provenance tag on a place suggestion: which data source found it.
 * "OSM + Overture" when both know the place.
 */
export function PlaceSourceTag({
  source,
  sources,
}: Readonly<
  Pick<PlaceSuggestion, "source" | "sources">
>): React.JSX.Element | null {
  const shown = sources?.length ? sources : source ? [source] : [];
  if (shown.length === 0) return null;
  return (
    // The Badge look on a span: the tag sits inside suggestion buttons.
    <span
      className={cn(
        badgeVariants({ variant: "secondary" }),
        "whitespace-nowrap align-middle text-muted-foreground",
      )}
    >
      {shown.map((s) => SOURCE_LABEL[s]).join(" + ")}
    </span>
  );
}

/**
 * Says that a suggestion already is a saved portfolio location, with the
 * start of its note, so the underwriter does not add it twice.
 */
export function PlacePortfolioBadge({
  portfolio,
}: Readonly<Pick<PlaceSuggestion, "portfolio">>): React.JSX.Element | null {
  const { t } = useTranslation();
  const first = portfolio?.[0];
  if (!first) return null;
  const more = (portfolio?.length ?? 1) - 1;
  return (
    <span className="mt-0.5 flex min-w-0 items-center gap-1.5">
      <Badge variant="secondary" className="shrink-0">
        {more > 0
          ? t("places.inPortfolioMore", {
              portfolio: portfolioName(first.sessionName, t),
              count: more,
            })
          : t("places.inPortfolio", {
              portfolio: portfolioName(first.sessionName, t),
            })}
      </Badge>
      {first.notesExcerpt && (
        <span className="truncate text-xs text-muted-foreground">
          {first.notesExcerpt}
        </span>
      )}
    </span>
  );
}

/**
 * Warns that no source knows the street of a suggestion: the directory then
 * often has only the town, and the point may lie in a wood or a field.
 */
export function PlaceApproximateNote({
  approximate,
}: Readonly<Pick<PlaceSuggestion, "approximate">>): React.JSX.Element | null {
  const { t } = useTranslation();
  if (!approximate) return null;
  return (
    <span className="mt-0.5 text-xs text-muted-foreground">
      {t("places.approximate")}
    </span>
  );
}

/**
 * The place on the first line, its address smaller below with the source
 * tag at its end (see `splitPlaceLabel`). The tag used to sit in a column of
 * its own, which left the label a third of the 300 px dock.
 */
export function PlaceLabel({
  label,
  source,
  sources,
}: Readonly<
  Pick<PlaceSuggestion, "label" | "source" | "sources">
>): React.JSX.Element {
  const { title, detail } = splitPlaceLabel(label);
  return (
    <>
      <span className="font-medium break-words">{title}</span>
      <span className="text-xs break-words text-muted-foreground">
        {detail}
        {detail && " "}
        <PlaceSourceTag source={source} sources={sources} />
      </span>
    </>
  );
}
