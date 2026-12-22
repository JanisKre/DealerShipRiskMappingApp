import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, MapPin } from "lucide-react";
import { Button } from "@renderer/components/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@renderer/components/ui/command";
import { searchBias } from "@renderer/lib/searchBias";
import { Link } from "react-router-dom";
import { useDealerDirectoryStore } from "@renderer/store/dealerDirectoryStore";
import {
  PlaceApproximateNote,
  PlaceLabel,
  PlacePortfolioBadge,
} from "./PlaceSourceTag";
import type { PlaceSuggestion } from "@shared/ipc-schema";
import { coordinateLabel, parseCoordinatePair } from "@renderer/lib/placeName";
import {
  INITIAL_CURSOR,
  SUGGESTION_PAGE,
  showMoreSuggestions,
} from "@renderer/lib/suggestionCursor";

/** The place search shared by adding a location and correcting one. */

const DEBOUNCE_MS = 300;
const MIN_CHARS = 3;

type Suggestion = PlaceSuggestion;

/**
 * Compact address input field with Photon autocomplete (keyless, like in
 * the omnibox); typed coordinates are offered as the point itself. The list
 * is the shadcn Command (cmdk): arrow keys move through the suggestions and
 * Enter picks the highlighted one.
 */
export function PlaceSearch({
  label,
  placeholder,
  onPick,
  onEscape,
  directoryHints = false,
  disabled = false,
  initialValue = "",
}: Readonly<{
  /** Accessible name of the field. */
  label: string;
  placeholder: string;
  /** `typedPoint`: the user typed coordinates, the label is no address. */
  onPick: (place: PlaceSuggestion, typedPoint: boolean) => void;
  /** Escape in the field; without it the key goes to the dialog around. */
  onEscape?: () => void;
  /** Offer the dealer directory (download, update) under the field. */
  directoryHints?: boolean;
  disabled?: boolean;
  /** Searched for at once, for example the address to correct. */
  initialValue?: string;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [value, setValue] = useState(initialValue);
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
    onPick(s, parseCoordinatePair(trimmed) != null);
    setValue("");
    setSuggestions([]);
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
          if (e.key === "Escape" && onEscape) {
            e.preventDefault();
            onEscape();
          }
        }}
      >
        <CommandInput
          ref={inputRef}
          value={value}
          onValueChange={setValue}
          disabled={disabled}
          placeholder={placeholder}
          aria-label={label}
          {...(onEscape ? { "aria-keyshortcuts": "Escape" } : {})}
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
      {directoryHints &&
        directoryStatus === null &&
        trimmed.length >= MIN_CHARS && (
          <p className="mt-1 text-xs text-muted-foreground">
            {t("map.locationsPanel.directoryHintPrefix")}{" "}
            <Button asChild variant="link" size="inline">
              <Link to="/settings">
                {t("map.locationsPanel.directoryHintLink")}
              </Link>
            </Button>
          </p>
        )}
      {directoryHints &&
        directoryUpdate?.updateAvailable &&
        trimmed.length >= MIN_CHARS && (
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
