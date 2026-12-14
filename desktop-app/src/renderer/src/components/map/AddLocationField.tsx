import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, MapPin } from "lucide-react";
import { notify } from "@renderer/lib/notify";
import { Button } from "@renderer/components/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@renderer/components/ui/command";
import { useAppStore } from "@renderer/store/appStore";
import { searchBias } from "@renderer/lib/searchBias";
import { Link } from "react-router-dom";
import { useDealerDirectoryStore } from "@renderer/store/dealerDirectoryStore";
import {
  PlaceApproximateNote,
  PlaceLabel,
  PlacePortfolioBadge,
} from "./PlaceSourceTag";
import type { PlaceSuggestion } from "@shared/ipc-schema";
import {
  coordinateLabel,
  nameForPlace,
  parseCoordinatePair,
} from "@renderer/lib/placeName";
import {
  INITIAL_CURSOR,
  SUGGESTION_PAGE,
  showMoreSuggestions,
} from "@renderer/lib/suggestionCursor";

/** The search field that adds a location by name or address. */

const DEBOUNCE_MS = 300;
const MIN_CHARS = 3;

type Suggestion = PlaceSuggestion;

/**
 * Compact address input field with Photon autocomplete (keyless, like in
 * the omnibox). Selecting a suggestion adds the location directly to the portfolio;
 * the auto-selection in `addAndAnalyze` makes the map fly to it. The list
 * is the shadcn Command (cmdk): arrow keys move through the suggestions,
 * Enter adds the highlighted one and Escape closes the field.
 */
export function AddLocationField({
  onDone,
}: Readonly<{
  /** `added`: a suggestion was picked (false: closed with Escape). */
  onDone: (added: boolean) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [value, setValue] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  /** Query the current suggestions (or the "no matches" note) belong to. */
  const [answeredFor, setAnsweredFor] = useState<string | null>(null);
  const [cursor, setCursor] = useState(INITIAL_CURSOR);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  /** Photon unreachable for the current answer: local suggestions only. */
  const [onlineUnavailable, setOnlineUnavailable] = useState(false);
  const [proxySignInMissing, setProxySignInMissing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const directoryStatus = useDealerDirectoryStore((s) => s.status);
  const directoryUpdate = useDealerDirectoryStore((s) => s.update);
  const loadDirectoryStatus = useDealerDirectoryStore((s) => s.loadStatus);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (directoryStatus === undefined) void loadDirectoryStatus();
  }, [directoryStatus, loadDirectoryStatus]);

  const trimmed = value.trim();

  // Debounced autocomplete — discards stale responses.
  useEffect(() => {
    if (trimmed.length < MIN_CHARS) {
      setSuggestions([]);
      setAnsweredFor(null);
      setError(false);
      setOnlineUnavailable(false);
      return;
    }
    // Typed coordinates are the point itself; a place search would answer
    // them with unrelated places.
    const point = parseCoordinatePair(trimmed);
    if (point) {
      setSuggestions([{ label: coordinateLabel(point), ...point }]);
      setOnlineUnavailable(false);
      setError(false);
      setCursor(INITIAL_CURSOR);
      setAnsweredFor(trimmed);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(false);
      try {
        const result = await window.api.placesAutocomplete(
          trimmed,
          searchBias(),
        );
        if (!cancelled) {
          setSuggestions(result.suggestions);
          setOnlineUnavailable(result.onlineUnavailable);
          setProxySignInMissing(result.proxySignInMissing);
          setCursor(INITIAL_CURSOR);
          setAnsweredFor(trimmed);
        }
      } catch (e) {
        if (!cancelled) {
          // The raw IPC message ("Error invoking remote method …") is for
          // the log, not for the user.
          console.warn("Address autocomplete failed:", e);
          setSuggestions([]);
          setAnsweredFor(null);
          setOnlineUnavailable(false);
          setError(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed]);

  function pick(s: Suggestion): void {
    const typedPoint = parseCoordinatePair(trimmed) != null;
    const name = nameForPlace(s, useAppStore.getState().dealerships);
    void useAppStore
      .getState()
      .addAndAnalyze([
        {
          id: crypto.randomUUID(),
          name,
          // Coordinates are no address to look a parcel up by.
          address: typedPoint ? undefined : s.label,
          lat: s.lat,
          lon: s.lon,
        },
      ])
      .then((skipped) => {
        // Already in the portfolio: say so instead of doing nothing.
        if (skipped > 0)
          notify.info(t("start.duplicatesSkipped", { count: skipped }));
        else notify.success(t("map.locationsPanel.added", { name }));
      })
      .catch((err: unknown) => {
        console.error("Adding the location failed:", err);
      });
    setValue("");
    setSuggestions([]);
    onDone(true);
  }

  // Typed far enough, no answer yet: the search is on its way (SHL-09).
  const searching =
    !error &&
    trimmed.length >= MIN_CHARS &&
    (loading || answeredFor !== trimmed);

  const noMatches =
    !loading &&
    !error &&
    !onlineUnavailable &&
    answeredFor === trimmed &&
    trimmed.length >= MIN_CHARS &&
    suggestions.length === 0;

  return (
    <div>
      <Command
        shouldFilter={false}
        loop
        className="rounded-md border bg-background focus-within:ring-[3px] focus-within:ring-ring/50"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onDone(false);
          }
        }}
      >
        <CommandInput
          ref={inputRef}
          value={value}
          onValueChange={setValue}
          placeholder={t("map.locationsPanel.addressPlaceholder")}
          aria-label={t("map.locationsPanel.addAddress")}
          aria-keyshortcuts="Escape"
        />
        {(searching || suggestions.length > 0) && (
          <CommandList className="max-h-80">
            {searching && suggestions.length === 0 && (
              <div
                role="status"
                className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground"
              >
                <Loader2 className="size-3.5 animate-spin" />
                {t("map.locationsPanel.searchingPlaces")}
              </div>
            )}
            {suggestions.length > 0 && (
              <CommandGroup>
                {suggestions.slice(0, cursor.visible).map((s, i) => (
                  <CommandItem
                    key={`${s.lat},${s.lon},${i}`}
                    value={`${i}`}
                    onSelect={() => pick(s)}
                    className="items-start"
                  >
                    <MapPin className="mt-0.5 size-3.5" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <PlaceLabel
                        label={s.label}
                        source={s.source}
                        sources={s.sources}
                      />
                      <PlacePortfolioBadge portfolio={s.portfolio} />
                      <PlaceApproximateNote approximate={s.approximate} />
                    </span>
                    {i === 0 && loading && (
                      <Loader2 className="ml-auto size-3.5 animate-spin" />
                    )}
                  </CommandItem>
                ))}
                {suggestions.length > cursor.visible && (
                  <CommandItem
                    value="show-more"
                    onSelect={() => setCursor(showMoreSuggestions)}
                    className="justify-center text-xs font-medium text-primary"
                  >
                    {t("places.showMore", {
                      count: Math.min(
                        SUGGESTION_PAGE,
                        suggestions.length - cursor.visible,
                      ),
                      rest: suggestions.length - cursor.visible,
                    })}
                  </CommandItem>
                )}
              </CommandGroup>
            )}
          </CommandList>
        )}
      </Command>
      {error && (
        <Alert variant="destructive" className="mt-1">
          <AlertTitle>{t("map.locationsPanel.searchFailed")}</AlertTitle>
          <AlertDescription>
            {t("map.locationsPanel.searchFailedHint")}
          </AlertDescription>
        </Alert>
      )}
      {onlineUnavailable && answeredFor === trimmed && (
        <p role="status" className="mt-1 text-xs text-muted-foreground">
          {t(
            proxySignInMissing
              ? "common.proxyAuthMissing"
              : suggestions.length > 0
                ? "places.onlineUnavailable"
                : "places.onlineUnavailableNoLocal",
          )}
        </p>
      )}
      {noMatches && (
        <p role="status" className="mt-1 text-xs text-muted-foreground">
          {t("ui.noMatches")}
        </p>
      )}
      {directoryStatus === null && trimmed.length >= MIN_CHARS && (
        <p className="mt-1 text-xs text-muted-foreground">
          {t("map.locationsPanel.directoryHintPrefix")}{" "}
          <Button asChild variant="link" size="inline">
            <Link to="/settings">
              {t("map.locationsPanel.directoryHintLink")}
            </Link>
          </Button>
        </p>
      )}
      {directoryUpdate?.updateAvailable && trimmed.length >= MIN_CHARS && (
        <p className="mt-1 text-xs text-muted-foreground">
          {t("places.updateAvailable", {
            release: directoryUpdate.latestRelease,
          })}{" "}
          <Button asChild variant="link" size="inline">
            <Link to="/settings">{t("places.updateLink")}</Link>
          </Button>
        </p>
      )}
    </div>
  );
}
