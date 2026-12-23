import { exportLocale, formatDateTime } from "@renderer/lib/format";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronsUpDown,
  FileUp,
  FolderOpen,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { errorReason, notify } from "@renderer/lib/notify";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Input } from "@renderer/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
import { Label } from "@renderer/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@renderer/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@renderer/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { EmptyState } from "@renderer/components/common/EmptyState";
import type { Session } from "@shared/types";
import { hasManualEdits } from "@shared/portfolio-merge";
import { useAppStore } from "@renderer/store/appStore";
import { portfolioName } from "@renderer/lib/portfolioName";
import {
  groupSessions,
  isSnapshot,
  type SessionSummary,
} from "@renderer/lib/portfolioSessions";
import { Alert } from "@renderer/components/ui/alert";
import { Badge } from "@renderer/components/ui/badge";
import {
  PORTFOLIO_FILE_INVALID,
  PORTFOLIO_FILE_TOO_LARGE,
} from "@shared/constants";

/**
 * The portfolio title, merged with everything else portfolio-scoped: start
 * a new one, switch to a different saved one, or rename/delete any saved
 * one — all from one control, since they're all "which/what portfolio,"
 * not separate concerns.
 */
export function PortfolioSwitcher({
  descriptionKey,
}: Readonly<{ descriptionKey?: string }>): React.JSX.Element {
  const { t } = useTranslation();
  const sessionId = useAppStore((s) => s.sessionId);
  const sessionName = useAppStore((s) => s.sessionName);
  const newPortfolio = useAppStore((s) => s.newPortfolio);
  const switchSession = useAppStore((s) => s.switchSession);
  const renameSavedSession = useAppStore((s) => s.renameSavedSession);
  const deleteSavedSession = useAppStore((s) => s.deleteSavedSession);
  const openImportedSession = useAppStore((s) => s.openImportedSession);
  const mergeSession = useAppStore((s) => s.mergeSession);
  const locationCount = useAppStore((s) => s.dealerships.length);
  const hasLocations = locationCount > 0;
  const activeIsSnapshot = useAppStore((s) => s.sessionSnapshotOf != null);

  const [open, setOpen] = useState(false);
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pendingImport, setPendingImport] = useState<Session | null>(null);
  // Rename and delete happen in a dialog of their own, like every other
  // confirmation in the app; the list closes first.
  const [renaming, setRenaming] = useState<SessionSummary | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [deleting, setDeleting] = useState<{
    session: SessionSummary;
    /** Locations it holds; null while loading or when unknown. */
    count: number | null;
  } | null>(null);

  async function loadList(): Promise<void> {
    setLoading(true);
    try {
      setSessions(await window.api.listSessions());
    } catch (err) {
      console.error("Loading the portfolio list failed:", err);
      setSessions([]);
    } finally {
      setLoading(false);
    }
  }

  function handleOpenChange(next: boolean): void {
    setOpen(next);
    if (next) {
      void loadList();
    } else {
      setPendingImport(null);
    }
  }

  async function handleNew(): Promise<void> {
    setBusy(true);
    try {
      await newPortfolio();
      setOpen(false);
    } catch (err) {
      notify.error(t("shell.portfolioSwitcher.newFailed"), { cause: err });
    } finally {
      setBusy(false);
    }
  }

  async function handleSwitch(id: string): Promise<void> {
    if (id === sessionId) {
      setOpen(false);
      return;
    }
    setBusy(true);
    try {
      await switchSession(id);
      setOpen(false);
    } catch (err) {
      notify.error(t("shell.portfolioSwitcher.switchFailed"), { cause: err });
    } finally {
      setBusy(false);
    }
  }

  async function handleImportFile(): Promise<void> {
    setBusy(true);
    try {
      const session = await window.api.importPortfolioFile(exportLocale());
      if (session) setPendingImport(session);
    } catch (err) {
      // A file that is no portfolio gets its own sentence instead of the
      // parser's text.
      if (errorReason(err).includes(PORTFOLIO_FILE_INVALID))
        notify.error(t("shell.portfolioSwitcher.importFailed"), {
          description: t("shell.portfolioSwitcher.importInvalid"),
        });
      else if (errorReason(err).includes(PORTFOLIO_FILE_TOO_LARGE))
        notify.error(t("shell.portfolioSwitcher.importFailed"), {
          description: t("shell.portfolioSwitcher.importTooLarge"),
        });
      else
        notify.error(t("shell.portfolioSwitcher.importFailed"), { cause: err });
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenImported(): Promise<void> {
    if (!pendingImport) return;
    setBusy(true);
    try {
      await openImportedSession(pendingImport);
      setPendingImport(null);
      setOpen(false);
    } catch (err) {
      notify.error(t("shell.portfolioSwitcher.importOpenFailed"), {
        cause: err,
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleMergeImported(): Promise<void> {
    if (!pendingImport) return;
    setBusy(true);
    try {
      const result = await mergeSession(pendingImport);
      notify.success(
        t("shell.portfolioSwitcher.mergeDone", {
          added: result.addedIds.length,
          updated: result.updatedIds.length,
        }),
      );
      if (result.conflictNames.length > 0)
        notify.warning(
          t("shell.portfolioSwitcher.mergeConflicts", {
            count: result.conflictNames.length,
          }),
          { description: result.conflictNames.slice(0, 5).join(", ") },
        );
      setPendingImport(null);
      setOpen(false);
    } catch (err) {
      notify.error(t("shell.portfolioSwitcher.mergeFailed"), { cause: err });
    } finally {
      setBusy(false);
    }
  }

  function startRename(session: SessionSummary): void {
    setOpen(false);
    setRenaming(session);
    setRenameDraft(portfolioName(session.name, t));
  }

  async function commitRename(): Promise<void> {
    const session = renaming;
    const trimmed = renameDraft.trim();
    if (!session || !trimmed) return;
    setRenaming(null);
    try {
      await renameSavedSession(session.id, trimmed);
      notify.success(t("shell.portfolioSwitcher.renamed", { name: trimmed }));
    } catch (err) {
      notify.error(t("shell.portfolioSwitcher.renameFailed"), { cause: err });
    }
  }

  async function startDelete(session: SessionSummary): Promise<void> {
    setOpen(false);
    const isOpen = session.id === sessionId;
    setDeleting({ session, count: isOpen ? locationCount : null });
    if (isOpen) return;
    // The list has no counts; the confirmation says what goes with it.
    try {
      const loaded = await window.api.loadSession(session.id);
      setDeleting((current) =>
        current?.session.id === session.id
          ? { session, count: loaded?.dealerships.length ?? null }
          : current,
      );
    } catch {
      // Without a count the dialog still names the portfolio.
    }
  }

  async function confirmDelete(): Promise<void> {
    if (!deleting) return;
    const { session } = deleting;
    setDeleting(null);
    const wasOpen = session.id === sessionId;
    try {
      const openedName = await deleteSavedSession(session.id);
      const name = portfolioName(session.name, t);
      // Deleting the open portfolio switches to another one: say so.
      notify.success(
        wasOpen && openedName
          ? t("shell.portfolioSwitcher.deletedOpenSwitched", {
              name,
              next: portfolioName(openedName, t),
            })
          : t("shell.portfolioSwitcher.deletedOpen", { name }),
      );
    } catch (err) {
      notify.error(t("shell.portfolioSwitcher.deleteFailed"), { cause: err });
    }
  }

  const grouped = groupSessions(sessions ?? []);

  function renderRow(session: SessionSummary): React.JSX.Element {
    const name = portfolioName(session.name, t);
    const active = session.id === sessionId;
    return (
      // The row menu sits next to the item, not inside it: cmdk would take
      // its click and Enter as choosing the portfolio.
      <div key={session.id} className="flex items-center gap-0.5">
        <CommandItem
          value={`${name} ${session.id}`}
          onSelect={() => void handleSwitch(session.id)}
          aria-current={active || undefined}
          className="min-w-0 flex-1"
        >
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className={
                  active ? "truncate font-semibold" : "truncate font-medium"
                }
              >
                {name}
              </span>
              {isSnapshot(session, sessions ?? []) && (
                <Badge variant="outline" className="shrink-0 font-normal">
                  {t("shell.portfolioSwitcher.snapshotBadge")}
                </Badge>
              )}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {active
                ? t("shell.portfolioSwitcher.openNow", {
                    date: formatDateTime(session.updatedAt),
                  })
                : formatDateTime(session.updatedAt)}
            </span>
          </span>
        </CommandItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <HintButton
              size="icon-xs"
              variant="ghost"
              side="right"
              className="text-muted-foreground"
              aria-label={t("shell.portfolioSwitcher.actionsFor", { name })}
            >
              <MoreHorizontal />
            </HintButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => startRename(session)}>
              <Pencil />
              {t("shell.portfolioSwitcher.rename")}
            </DropdownMenuItem>
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onSelect={() => void startDelete(session)}
            >
              <Trash2 />
              {t("shell.portfolioSwitcher.delete")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }

  return (
    <>
      <Popover open={open} onOpenChange={handleOpenChange}>
        <Tooltip delayDuration={150}>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                className="h-auto max-w-[16rem] min-w-0 justify-start gap-1.5 px-1.5 py-1 text-left"
                disabled={busy}
                aria-label={`${portfolioName(sessionName, t)}: ${t("shell.portfolioSwitcher.trigger")}`}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-sm font-semibold leading-tight">
                      {portfolioName(sessionName, t)}
                    </span>
                    {activeIsSnapshot && (
                      <Badge variant="outline" className="shrink-0 font-normal">
                        {t("shell.portfolioSwitcher.snapshotBadge")}
                      </Badge>
                    )}
                  </span>
                  {descriptionKey && (
                    <span className="truncate text-xs font-normal leading-tight text-muted-foreground">
                      {t(descriptionKey)}
                    </span>
                  )}
                </span>
                {busy ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <ChevronsUpDown className="text-muted-foreground" />
                )}
              </Button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {t("shell.portfolioSwitcher.trigger")}
          </TooltipContent>
        </Tooltip>
        <PopoverContent align="start" className="w-80 p-0">
          <Command>
            <CommandInput placeholder={t("shell.portfolioSwitcher.search")} />
            {pendingImport && (
              <Alert icon={FileUp} className="m-1 w-auto space-y-2 text-xs">
                <p>
                  {t("shell.portfolioSwitcher.importFound", {
                    name: pendingImport.name,
                    count: pendingImport.dealerships.length,
                    edited:
                      pendingImport.dealerships.filter(hasManualEdits).length,
                  })}
                </p>
                {hasLocations && (
                  <>
                    <Button
                      size="xs"
                      className="w-full"
                      disabled={busy}
                      onClick={() => void handleMergeImported()}
                    >
                      {t("shell.portfolioSwitcher.importMerge")}
                    </Button>
                    <p className="text-muted-foreground">
                      {t("shell.portfolioSwitcher.importMergeHint")}
                    </p>
                  </>
                )}
                <Button
                  size="xs"
                  variant="outline"
                  className="w-full"
                  disabled={busy}
                  onClick={() => void handleOpenImported()}
                >
                  {t("shell.portfolioSwitcher.importOpenNew")}
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  className="w-full"
                  onClick={() => setPendingImport(null)}
                >
                  {t("common.cancel")}
                </Button>
              </Alert>
            )}
            <CommandList className="max-h-96">
              <CommandEmpty>
                {t("shell.portfolioSwitcher.noMatch")}
              </CommandEmpty>
              <CommandGroup>
                <CommandItem onSelect={() => void handleNew()}>
                  <Plus />
                  {t("shell.portfolioSwitcher.newPortfolio")}
                </CommandItem>
                <CommandItem
                  disabled={busy}
                  onSelect={() => void handleImportFile()}
                >
                  <FileUp />
                  {t("shell.portfolioSwitcher.importFile")}
                </CommandItem>
              </CommandGroup>
              <CommandSeparator />
              {loading && (
                <div className="flex items-center justify-center py-3">
                  <Loader2 className="size-4 animate-spin text-muted-foreground" />
                </div>
              )}
              {!loading && sessions?.length === 0 && (
                <EmptyState
                  compact
                  icon={FolderOpen}
                  title={t("shell.portfolioSwitcher.empty")}
                />
              )}
              {!loading && sessions && sessions.length > 0 && (
                <>
                  <CommandGroup
                    heading={t("shell.portfolioSwitcher.savedPortfolios")}
                  >
                    {grouped.portfolios.map(renderRow)}
                  </CommandGroup>
                  {grouped.snapshots.length > 0 && (
                    <CommandGroup
                      heading={t("shell.portfolioSwitcher.snapshotsHeading")}
                    >
                      {grouped.snapshots.map(renderRow)}
                    </CommandGroup>
                  )}
                </>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      <Dialog
        open={renaming !== null}
        onOpenChange={(next) => {
          if (!next) setRenaming(null);
        }}
      >
        <DialogContent className="max-w-md">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void commitRename();
            }}
          >
            <DialogHeader>
              <DialogTitle>
                {t("shell.portfolioSwitcher.renameTitle")}
              </DialogTitle>
              <DialogDescription>
                {renaming &&
                  t("shell.portfolioSwitcher.renameDescription", {
                    name: portfolioName(renaming.name, t),
                  })}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="portfolio-rename">
                {t("portfolioImport.nameLabel")}
              </Label>
              <Input
                id="portfolio-rename"
                autoFocus
                value={renameDraft}
                maxLength={120}
                onChange={(e) => setRenameDraft(e.target.value)}
              />
              {!renameDraft.trim() && (
                <p className="text-sm text-destructive">
                  {t("shell.portfolioSwitcher.nameRequired")}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setRenaming(null)}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={!renameDraft.trim()}>
                {t("shell.portfolioSwitcher.rename")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleting !== null}
        onOpenChange={(next) => {
          if (!next) setDeleting(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {t("shell.portfolioSwitcher.deleteTitle")}
            </DialogTitle>
            <DialogDescription>
              {deleting &&
                (deleting.count == null
                  ? t("shell.portfolioSwitcher.deleteDescription", {
                      name: portfolioName(deleting.session.name, t),
                    })
                  : t("shell.portfolioSwitcher.deleteDescriptionCount", {
                      name: portfolioName(deleting.session.name, t),
                      count: deleting.count,
                    }))}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              {t("common.cancel")}
            </Button>
            <Button variant="destructive" onClick={() => void confirmDelete()}>
              <Trash2 />
              {t("shell.portfolioSwitcher.deleteConfirmButton")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
