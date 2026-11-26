import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, Heart, Loader2, Lock, Search, X } from "lucide-react";
import type {
  HfModelFiles,
  HfModelSort,
  HfModelSummary,
  OllamaPullChunk,
} from "@shared/ipc-schema";
import { ollamaHfModelName } from "@shared/llm-config";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { Checkbox } from "@renderer/components/ui/checkbox";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Input } from "@renderer/components/ui/input";
import { Progress } from "@renderer/components/ui/progress";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import { num, uiLocale } from "@renderer/lib/format";
import { errorReason } from "@renderer/lib/notify";
import { cn } from "@renderer/lib/utils";

/** Default pick for most machines: good quality at about 4.5 bits/weight. */
const RECOMMENDED_QUANT = "Q4_K_M";

/**
 * Files up to this size run on a computer with 16 GB of memory (the model
 * needs about its file size plus the context in free memory).
 */
const FITS_16_GB_BYTES = 10 * 1024 ** 3;

/**
 * Repositories whose name says the model's safety training was removed.
 * Hidden by default in a business app; one checkbox shows them.
 */
const UNFILTERED_NAME =
  /uncensor|abliterat|obliterat|heretic|hellfire|nsfw|unfilter|jailbr[eo]a?k|lewd|erotic/iu;

export function isUnfilteredModel(repoId: string): boolean {
  return UNFILTERED_NAME.test(repoId);
}

function formatBytes(bytes: number | undefined): string {
  if (bytes == null) return "–";
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${num(gb, 1)} GB` : `${num(bytes / 1024 ** 2)} MB`;
}

function formatCount(n: number | undefined): string {
  if (n == null) return "–";
  return new Intl.NumberFormat(uiLocale(), { notation: "compact" }).format(n);
}

type PullState =
  | { phase: "running"; model: string; chunk: OllamaPullChunk | null }
  | { phase: "error"; model: string; message: string; unreachable: boolean };

/**
 * Discovers GGUF models on the Hugging Face Hub at runtime (always current,
 * no app update needed) and installs a chosen quantization into the local
 * Ollama via `ollama pull hf.co/<repo>:<quant>`.
 */
export function HuggingFaceModelBrowser({
  canInstall,
  onInstalled,
}: Readonly<{
  /** Only Ollama can pull from Hugging Face; other runtimes just browse. */
  canInstall: boolean;
  onInstalled: (model: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [showUnfiltered, setShowUnfiltered] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<HfModelSort>("trending");
  const [results, setResults] = useState<HfModelSummary[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [files, setFiles] = useState<Record<string, HfModelFiles>>({});
  const [filesError, setFilesError] = useState<string | null>(null);
  const [pull, setPull] = useState<PullState | null>(null);
  const cancelPullRef = useRef<(() => void) | null>(null);

  // Abort a running pull when the settings page is left.
  useEffect(() => () => cancelPullRef.current?.(), []);

  async function search(nextSort = sort): Promise<void> {
    setSearching(true);
    setSearchError(null);
    try {
      setResults(await window.api.searchHfModels(query.trim(), nextSort));
    } catch (err) {
      setSearchError(errorReason(err));
    } finally {
      setSearching(false);
    }
  }

  async function toggleRepo(repoId: string, next: boolean): Promise<void> {
    if (!next) {
      if (expanded === repoId) setExpanded(null);
      return;
    }
    setExpanded(repoId);
    setFilesError(null);
    if (files[repoId]) return;
    try {
      const info = await window.api.hfModelFiles(repoId);
      setFiles((prev) => ({ ...prev, [repoId]: info }));
    } catch (err) {
      setFilesError(errorReason(err));
    }
  }

  function install(repoId: string, quant: string): void {
    const model = ollamaHfModelName(repoId, quant);
    cancelPullRef.current?.();
    setPull({ phase: "running", model, chunk: null });
    cancelPullRef.current = window.api.pullOllamaModel(model, (chunk) => {
      if (chunk.type === "done") {
        cancelPullRef.current = null;
        setPull(null);
        onInstalled(chunk.model);
      } else if (chunk.type === "error") {
        cancelPullRef.current = null;
        setPull({
          phase: "error",
          model,
          message: chunk.message,
          unreachable: chunk.code === "unreachable",
        });
      } else {
        setPull({ phase: "running", model, chunk });
      }
    });
  }

  function cancelPull(): void {
    cancelPullRef.current?.();
    cancelPullRef.current = null;
    setPull(null);
  }

  const hidden = results?.filter((m) => isUnfilteredModel(m.id)).length ?? 0;
  const shown =
    results?.filter((m) => showUnfiltered || !isUnfilteredModel(m.id)) ?? null;

  return (
    <Disclosure
      title={t("settings.hf.title")}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next && !results) void search();
      }}
    >
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">
          {t(
            canInstall ? "settings.hf.description" : "settings.hf.otherRuntime",
          )}
        </p>

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <Input
            className="min-w-0 flex-1"
            value={query}
            maxLength={100}
            placeholder={t("settings.hf.searchPlaceholder")}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Button type="submit" variant="outline" disabled={searching}>
            {searching ? <Loader2 className="animate-spin" /> : <Search />}
            {t("settings.hf.search")}
          </Button>
        </form>

        <ToggleGroup
          type="single"
          variant="outline"
          value={sort}
          onValueChange={(v) => {
            if (!v) return;
            setSort(v as HfModelSort);
            void search(v as HfModelSort);
          }}
        >
          {(["trending", "downloads", "likes"] as const).map((s) => (
            // flex-none: in a narrow card the items shrank below their
            // label and the text touched the borders (HF-01).
            <ToggleGroupItem key={s} value={s} className="flex-none px-3">
              {t(`settings.hf.sort.${s}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>

        <p className="text-xs text-muted-foreground">
          {t("settings.hf.fitHint")}
        </p>

        {pull && (
          <PullStatus
            pull={pull}
            onCancel={cancelPull}
            onDismiss={() => setPull(null)}
          />
        )}

        {searchError && (
          <p className="text-sm text-destructive">
            {t("settings.hf.searchFailed", { error: searchError })}
          </p>
        )}

        {shown?.length === 0 && (
          <p className="text-xs text-muted-foreground">
            {t("settings.hf.noResults")}
          </p>
        )}

        {shown && shown.length > 0 && (
          <ul className="space-y-1">
            {shown.map((m) => (
              <li key={m.id}>
                <Disclosure
                  title={<span className="font-normal">{m.id}</span>}
                  summary={
                    <span className="flex items-center gap-2">
                      {isUnfilteredModel(m.id) && (
                        <Badge variant="outline">
                          {t("settings.hf.unfiltered")}
                        </Badge>
                      )}
                      <span className="flex items-center gap-0.5">
                        <Download className="size-3.5" />
                        {formatCount(m.downloads)}
                      </span>
                      <span className="flex items-center gap-0.5">
                        <Heart className="size-3.5" />
                        {formatCount(m.likes)}
                      </span>
                    </span>
                  }
                  open={expanded === m.id}
                  onOpenChange={(next) => void toggleRepo(m.id, next)}
                  contentClassName="p-0"
                >
                  <RepoFiles
                    info={files[m.id]}
                    error={filesError}
                    canInstall={canInstall && pull?.phase !== "running"}
                    onInstall={(quant) => install(m.id, quant)}
                  />
                </Disclosure>
              </li>
            ))}
          </ul>
        )}

        {hidden > 0 && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Checkbox
              checked={showUnfiltered}
              onCheckedChange={(v) => setShowUnfiltered(v === true)}
            />
            {t("settings.hf.showUnfiltered", { count: hidden })}
          </label>
        )}
      </div>
    </Disclosure>
  );
}

function RepoFiles({
  info,
  error,
  canInstall,
  onInstall,
}: Readonly<{
  info: HfModelFiles | undefined;
  error: string | null;
  canInstall: boolean;
  onInstall: (quant: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  if (error) {
    return (
      <p className="p-3 text-sm text-destructive">
        {t("settings.hf.filesFailed", { error })}
      </p>
    );
  }
  if (!info) {
    return (
      <div className="p-3">
        <Loader2 className="size-4 animate-spin text-muted-foreground" />
      </div>
    );
  }
  return (
    <div className="space-y-2 bg-muted/30 px-3 py-2">
      <div className="flex flex-wrap gap-1.5 text-xs text-muted-foreground">
        {info.parameters != null && (
          <Badge variant="outline">
            {t("settings.hf.parameters", {
              value: formatCount(info.parameters),
            })}
          </Badge>
        )}
        {info.contextLength != null && (
          <Badge variant="outline">
            {t("settings.hf.context", {
              value: formatCount(info.contextLength),
            })}
          </Badge>
        )}
        {info.gated && (
          <Badge variant="outline" className="gap-1">
            <Lock className="size-3.5" />
            {t("settings.hf.gated")}
          </Badge>
        )}
      </div>
      {info.quants.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {t("settings.hf.noQuants")}
        </p>
      ) : (
        <ul className="space-y-1">
          {info.quants.map((q) => (
            <li key={q.tag} className="flex items-center gap-2 text-xs">
              <span
                className={cn(
                  "w-20 shrink-0 font-mono",
                  q.tag === RECOMMENDED_QUANT && "font-semibold",
                )}
              >
                {q.tag}
              </span>
              <span className="w-16 shrink-0 text-muted-foreground">
                {formatBytes(q.sizeBytes)}
              </span>
              {q.tag === RECOMMENDED_QUANT && (
                <Badge variant="secondary">
                  {t("settings.hf.recommended")}
                </Badge>
              )}
              {q.sizeBytes != null && q.sizeBytes > FITS_16_GB_BYTES && (
                <Badge variant="outline">{t("settings.hf.tooLarge16")}</Badge>
              )}
              <Button
                size="xs"
                variant="outline"
                className="ml-auto"
                disabled={!canInstall}
                onClick={() => onInstall(q.tag)}
              >
                {t("settings.hf.install")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PullStatus({
  pull,
  onCancel,
  onDismiss,
}: Readonly<{
  pull: PullState;
  onCancel: () => void;
  onDismiss: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  if (pull.phase === "error") {
    return (
      <div className="space-y-1 rounded-md border border-destructive/40 p-3 text-xs">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm text-destructive">
            {pull.unreachable
              ? t("settings.hf.ollamaUnreachable")
              : t("settings.hf.pullFailed", {
                  error: errorReason(pull.message),
                })}
          </p>
          <HintButton
            variant="ghost"
            size="icon-xs"
            aria-label={t("ui.dismiss")}
            onClick={onDismiss}
          >
            <X />
          </HintButton>
        </div>
        {pull.unreachable && (
          <Button variant="link" size="xs" className="px-0" asChild>
            <a
              href="https://ollama.com/download"
              target="_blank"
              rel="noreferrer"
            >
              ollama.com/download
            </a>
          </Button>
        )}
      </div>
    );
  }
  const chunk = pull.chunk?.type === "progress" ? pull.chunk : null;
  const percent =
    chunk?.totalBytes && chunk.completedBytes != null
      ? Math.min(100, (chunk.completedBytes / chunk.totalBytes) * 100)
      : null;
  return (
    <div className="space-y-2 rounded-md border p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate font-mono">{pull.model}</span>
        <Button size="xs" variant="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
      <Progress value={percent ?? 0} />
      <p className="text-muted-foreground">
        {chunk?.status || t("settings.hf.starting")}
        {chunk?.totalBytes
          ? ` · ${formatBytes(chunk.completedBytes ?? 0)} / ${formatBytes(chunk.totalBytes)}`
          : ""}
      </p>
    </div>
  );
}
