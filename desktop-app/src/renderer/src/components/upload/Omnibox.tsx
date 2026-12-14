import { Alert, AlertTitle } from "@renderer/components/ui/alert";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import type { TFunction } from "i18next";
import {
  Loader2,
  MapPin,
  Paperclip,
  Send,
  Sparkles,
  Square,
} from "lucide-react";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Input } from "@renderer/components/ui/input";
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@renderer/components/ui/command";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import { classifyInput } from "@renderer/lib/classifyInput";
import { cn } from "@renderer/lib/utils";
import {
  INITIAL_CURSOR,
  SUGGESTION_PAGE,
  showMoreSuggestions,
} from "@renderer/lib/suggestionCursor";
import { searchBias } from "@renderer/lib/searchBias";
import {
  PlaceApproximateNote,
  PlaceLabel,
  PlacePortfolioBadge,
} from "@renderer/components/map/PlaceSourceTag";
import { useDealerDirectoryStore } from "@renderer/store/dealerDirectoryStore";
import type { PlaceSuggestion } from "@shared/ipc-schema";

export interface PlacePick {
  label: string;
  lat: number;
  lon: number;
}

/** The two explicit input modes of the omnibox. */
export type OmniMode = "address" | "chat";

interface Props {
  /** Selecting (or sending) an address incl. coordinates. */
  onPickAddress: (pick: PlacePick) => void;
  /**
   * Sending a question → to the AI (portfolio chat). Returning `false` means
   * it was refused (e.g. no AI set up); the text then stays in the input.
   */
  onAskQuestion: (question: string) => boolean | void;
  /** Optional file upload (CSV/TSV/Excel) directly from the composer. */
  onUploadFile?: (file: File) => void | Promise<void>;
  /**
   * Restricted mode list, e.g. `["chat"]` for the chat panel without
   * address input. Default: both modes.
   */
  modes?: OmniMode[];
  disabled?: boolean;
  /**
   * While an answer streams: the send button becomes a stop button in the
   * same place (as in Claude), instead of a separate button above the input.
   */
  onStop?: () => void;
  /** Smaller variant for the chat dock (narrower than the large start omnibox). */
  compact?: boolean;
  /**
   * Text to put into the input and focus, e.g. a sentence start offered by
   * "new dashboard". A new `key` applies it again.
   */
  draft?: { text: string; key: number };
}

type Suggestion = PlaceSuggestion;

const DEBOUNCE_MS = 300;
const MIN_CHARS = 3;

/** Mode-dependent UI text/icon bundle. */
function modeMeta(
  t: TFunction,
): Record<
  OmniMode,
  { icon: typeof MapPin; placeholder: string; helper: string }
> {
  return {
    address: {
      icon: MapPin,
      placeholder: t("upload.omnibox.address.placeholder"),
      helper: t("upload.omnibox.address.helper"),
    },
    chat: {
      icon: Sparkles,
      placeholder: t("upload.omnibox.chat.placeholder"),
      helper: t("upload.omnibox.chat.helper"),
    },
  };
}

/**
 * Unified composer (at the bottom of the app) with an **explicit mode switch**:
 *
 * - **Address:** OpenStreetMap autocomplete via Photon (keyless). Send/Enter
 *   adopts the top suggestion as the location.
 * - **Chat:** Send/Enter passes the question on to the portfolio chat.
 *
 * The starting mode is determined once via {@link classifyInput} over the (empty)
 * initial value; after that the user switches manually.
 */
export function Omnibox({
  onPickAddress,
  onAskQuestion,
  onUploadFile,
  modes,
  disabled,
  onStop,
  compact,
  draft,
}: Readonly<Props>): React.JSX.Element {
  const { t } = useTranslation();
  const enabledModes: OmniMode[] = modes ?? ["address", "chat"];
  const [value, setValue] = useState("");
  const [mode, setMode] = useState<OmniMode>(() => {
    const initial = classifyInput("") === "address" ? "address" : "chat";
    return enabledModes.includes(initial)
      ? initial
      : (enabledModes[0] ?? "chat");
  });
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [cursor, setCursor] = useState(INITIAL_CURSOR);
  // The highlighted suggestion, as cmdk's value (its index); arrow keys
  // and the pointer move it, Enter picks it.
  const [highlighted, setHighlighted] = useState("0");
  const active = Math.min(
    Number.parseInt(highlighted, 10) || 0,
    Math.max(0, suggestions.length - 1),
  );
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Photon unreachable for the current answer: local suggestions only. */
  const [onlineUnavailable, setOnlineUnavailable] = useState(false);
  const [proxySignInMissing, setProxySignInMissing] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!draft) return;
    setValue(draft.text);
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    // Caret after the offered text, ready to continue the sentence.
    requestAnimationFrame(() =>
      input.setSelectionRange(draft.text.length, draft.text.length),
    );
  }, [draft]);
  const uploadRef = useRef<HTMLInputElement>(null);
  const directoryStatus = useDealerDirectoryStore((s) => s.status);
  const directoryUpdate = useDealerDirectoryStore((s) => s.update);
  const loadDirectoryStatus = useDealerDirectoryStore((s) => s.loadStatus);

  const isAddress = mode === "address";

  useEffect(() => {
    if (isAddress && directoryStatus === undefined) void loadDirectoryStatus();
  }, [isAddress, directoryStatus, loadDirectoryStatus]);
  const trimmed = value.trim();
  // Sending is possible when a suggestion is present in address mode, or
  // text was typed in chat/dashboard mode.
  const canSend =
    !disabled && (isAddress ? suggestions.length > 0 : trimmed.length > 0);

  // Debounced autocomplete — only in address mode; discards stale responses.
  useEffect(() => {
    if (!isAddress || trimmed.length < MIN_CHARS) {
      setSuggestions([]);
      setError(null);
      setOnlineUnavailable(false);
      setOpen(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await window.api.placesAutocomplete(
          trimmed,
          searchBias(),
        );
        if (!cancelled) {
          setSuggestions(result.suggestions);
          setCursor(INITIAL_CURSOR);
          setHighlighted("0");
          setOnlineUnavailable(result.onlineUnavailable);
          setProxySignInMissing(result.proxySignInMissing);
          setOpen(true);
        }
      } catch (e) {
        if (!cancelled) {
          // The raw IPC message ("Error invoking remote method …") is for
          // the log, not for the user.
          console.warn("Address autocomplete failed:", e);
          setSuggestions([]);
          setOnlineUnavailable(false);
          setError(t("upload.omnibox.searchFailed"));
          setOpen(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed, isAddress, t]);

  // Clicking outside closes the suggestion list.
  useEffect(() => {
    function onDocClick(e: MouseEvent): void {
      if (boxRef.current && !boxRef.current.contains(e.target as Node))
        setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  function pick(s: Suggestion): void {
    onPickAddress({ label: s.label, lat: s.lat, lon: s.lon });
    setValue("");
    setSuggestions([]);
    setOpen(false);
  }

  /** Primary action per mode: adopt an address or send a chat question. */
  function submit(): void {
    if (isAddress) {
      if (suggestions.length > 0) pick(suggestions[active]);
      return;
    }
    if (!trimmed) return;
    if (onAskQuestion(trimmed) !== false) setValue("");
  }

  // The suggestion list is open with entries: cmdk (the Command around the
  // field) takes the arrow keys and Enter.
  const listShown =
    open && isAddress && (trimmed.length >= MIN_CHARS || error != null);
  const commandKeys = listShown && suggestions.length > 0;

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>): void {
    // Keys that edit the text stay with the field: cmdk would take Home/End
    // (and the arrows while there is no list) for its own list.
    if (
      e.key === "Home" ||
      e.key === "End" ||
      (!commandKeys && (e.key === "ArrowUp" || e.key === "ArrowDown"))
    )
      e.stopPropagation();
    if (e.key === "Enter") {
      if (commandKeys) return;
      e.preventDefault();
      submit();
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    }
  }

  /** File selected → pass to the parent handler, reset input for re-upload. */
  async function onFileChange(
    e: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const file = e.target.files?.[0];
    if (file && onUploadFile) await onUploadFile(file);
    if (uploadRef.current) uploadRef.current.value = "";
  }

  const meta = modeMeta(t)[mode];
  const Icon = meta.icon;

  let dropdownBody: React.JSX.Element;
  if (error) {
    dropdownBody = (
      <div className="p-2">
        <Alert variant="destructive">
          <AlertTitle>{error}</AlertTitle>
        </Alert>
      </div>
    );
  } else if (suggestions.length === 0) {
    dropdownBody = (
      <p
        role="status"
        className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground"
      >
        {loading && <Loader2 className="size-4 animate-spin" />}
        {loading
          ? t("upload.omnibox.searching")
          : proxySignInMissing
            ? t("common.proxyAuthMissing")
            : onlineUnavailable
              ? t("places.onlineUnavailableNoLocal")
              : t("upload.omnibox.noResults")}
      </p>
    );
  } else {
    dropdownBody = (
      <CommandList className="max-h-96">
        <CommandGroup>
          {suggestions.slice(0, cursor.visible).map((s, i) => (
            <CommandItem
              key={`${s.lat},${s.lon},${i}`}
              value={`${i}`}
              onSelect={() => pick(s)}
              className="items-start px-3 py-2"
            >
              <MapPin className="mt-0.5" />
              <span className="flex min-w-0 flex-1 flex-col">
                <PlaceLabel
                  label={s.label}
                  source={s.source}
                  sources={s.sources}
                />
                <PlacePortfolioBadge portfolio={s.portfolio} />
                <PlaceApproximateNote approximate={s.approximate} />
              </span>
            </CommandItem>
          ))}
          {suggestions.length > cursor.visible && (
            <CommandItem
              value="show-more"
              onSelect={() => {
                setCursor(showMoreSuggestions);
                // Back to the field: the arrow keys and Enter work there.
                inputRef.current?.focus();
              }}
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
      </CommandList>
    );
  }

  return (
    <Command
      ref={boxRef}
      shouldFilter={false}
      loop
      vimBindings={false}
      value={highlighted}
      onValueChange={setHighlighted}
      // Only the look of a plain box: the composer is not a popover.
      className="relative h-auto overflow-visible rounded-none bg-transparent"
    >
      {enabledModes.length > 1 && (
        <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-1">
          <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            value={mode}
            onValueChange={(v) => {
              // Radix fires "" when re-clicking the active item → ignore it.
              if (v) setMode(v as OmniMode);
            }}
            className="shrink-0 justify-start"
          >
            {enabledModes.includes("address") && (
              <ToggleGroupItem
                value="address"
                aria-label={t("upload.omnibox.addressToggleAriaLabel")}
                className="flex-none gap-1.5"
              >
                <MapPin className="size-4" />
                {t("upload.omnibox.addressToggleLabel")}
              </ToggleGroupItem>
            )}
            {enabledModes.includes("chat") && (
              <ToggleGroupItem
                value="chat"
                aria-label={t("upload.omnibox.chatToggleAriaLabel")}
                className="flex-none gap-1.5"
              >
                <Sparkles className="size-4" />
                {t("upload.omnibox.chatToggleLabel")}
              </ToggleGroupItem>
            )}
          </ToggleGroup>
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">
            {meta.helper}
          </p>
        </div>
      )}

      {listShown && (
        <div className="absolute bottom-full left-0 z-50 mb-2 w-full overflow-hidden rounded-md border bg-popover shadow-md">
          {dropdownBody}
          <div className="flex items-center gap-2 border-t px-3 py-1 text-xs text-muted-foreground">
            {onlineUnavailable && suggestions.length > 0 && (
              <span role="status">
                {t(
                  proxySignInMissing
                    ? "common.proxyAuthMissing"
                    : "places.onlineUnavailable",
                )}
              </span>
            )}
            {directoryUpdate?.updateAvailable && (
              <span>
                {t("places.updateAvailable", {
                  release: directoryUpdate.latestRelease,
                })}{" "}
                <Button asChild variant="link" size="inline">
                  <Link to="/settings">{t("places.updateLink")}</Link>
                </Button>
              </span>
            )}
            <span className="ml-auto">
              © OpenStreetMap · Photon
              {suggestions.some((s) => s.sources?.includes("overture")) &&
                " · Overture Maps"}
            </span>
          </div>
        </div>
      )}

      <div className="relative">
        <div
          className={cn(
            "relative flex items-center gap-2 rounded-xl border bg-background shadow-sm transition-colors focus-within:ring-2 focus-within:ring-ring/40",
            compact ? "px-2.5 py-1.5" : "px-3 py-2",
          )}
        >
          <Icon
            className={cn(
              "shrink-0 text-muted-foreground",
              compact ? "size-4" : "size-5",
            )}
          />
          <Input
            ref={inputRef}
            value={value}
            disabled={disabled}
            placeholder={meta.placeholder}
            aria-label={meta.placeholder}
            className={cn(
              // min-w-0: an input's intrinsic width pushed the send button
              // out of a narrow chat dock. The frame around it is the field.
              "h-auto min-w-0 flex-1 border-0 bg-transparent p-0 shadow-none focus-visible:ring-0",
              compact ? "text-sm" : "text-base",
            )}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={onKeyDown}
            onFocus={() => isAddress && suggestions.length > 0 && setOpen(true)}
          />
          {loading && (
            <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
          )}
          {onUploadFile && (
            <>
              <input
                ref={uploadRef}
                type="file"
                accept=".csv,.tsv,.txt,.xlsx"
                className="hidden"
                onChange={onFileChange}
              />
              <HintButton
                type="button"
                size={compact ? "icon-xs" : "icon"}
                variant="ghost"
                side="top"
                className="rounded-full text-muted-foreground"
                onClick={() => uploadRef.current?.click()}
                disabled={disabled}
                aria-label={t("upload.omnibox.importFile")}
              >
                <Paperclip />
              </HintButton>
            </>
          )}
          {onStop ? (
            <HintButton
              size={compact ? "icon-xs" : "icon"}
              side="top"
              className="rounded-full"
              onClick={onStop}
              aria-label={t("chat.stop")}
            >
              <Square className="fill-current" />
            </HintButton>
          ) : (
            <HintButton
              size={compact ? "icon-xs" : "icon"}
              side="top"
              className="rounded-full"
              onClick={submit}
              disabled={!canSend}
              aria-label={t("upload.omnibox.send")}
            >
              <Send />
            </HintButton>
          )}
        </div>
      </div>
    </Command>
  );
}
