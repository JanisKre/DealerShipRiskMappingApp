import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronsUpDown,
  History,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Input } from "@renderer/components/ui/input";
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
import { formatDateTime } from "@renderer/lib/format";
import { NEW_CONVERSATION_TITLE } from "@renderer/store/conversationStore";

type TFunction = ReturnType<typeof useTranslation>["t"];

interface Thread {
  id: string;
  name: string;
  updatedAt: string;
}

/** Display name of a thread; the store keeps an English sentinel for new ones. */
export function threadName(name: string, t: TFunction): string {
  return name === NEW_CONVERSATION_TITLE ? t("ui.newConversation") : name;
}

/**
 * Thread picker built like the portfolio switcher: a trigger with the open
 * thread, then a searchable history (Popover + Command) with name and date
 * per thread, the open one marked, and a "⋯" menu per row for rename and
 * delete, each in its own dialog.
 */
export function ConversationPicker({
  conversations,
  activeId,
  activeName,
  onSelect,
  onRename,
  onDelete,
}: Readonly<{
  conversations: Thread[];
  activeId: string | null;
  activeName: string;
  onSelect: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState<Thread | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [deleting, setDeleting] = useState<Thread | null>(null);

  function startRename(thread: Thread): void {
    setOpen(false);
    setRenameDraft(threadName(thread.name, t));
    setRenaming(thread);
  }

  function commitRename(): void {
    if (!renaming || !renameDraft.trim()) return;
    onRename(renaming.id, renameDraft.trim());
    setRenaming(null);
  }

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className="h-auto min-w-0 flex-1 justify-start gap-1.5 px-1.5 py-1 text-left"
            // Starts with the visible title (WCAG 2.5.3 label in name).
            aria-label={`${threadName(activeName, t)} – ${t("ui.switchThread")}`}
          >
            <MessageSquare className="text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate font-semibold leading-tight">
              {threadName(activeName, t)}
            </span>
            <ChevronsUpDown className="text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        {/* Right-aligned with collision padding: the chat dock sits at the
            window's right edge, so a left-aligned menu ran off-screen. */}
        <PopoverContent
          align="end"
          collisionPadding={8}
          className="w-80 max-w-[calc(100vw-1rem)] p-0"
        >
          {/* No "new conversation" entry: the + next to the picker does that. */}
          <Command>
            <CommandInput placeholder={t("chat.searchThreads")} />
            <CommandList className="max-h-80">
              {conversations.length === 0 ? (
                <EmptyState compact icon={History} title={t("ui.noThreads")} />
              ) : (
                <>
                  <CommandEmpty>{t("command.empty")}</CommandEmpty>
                  <CommandGroup heading={t("ui.chatHistory")}>
                    {conversations.map((conversation) => {
                      const name = threadName(conversation.name, t);
                      const active = conversation.id === activeId;
                      return (
                        // The row menu sits next to the item: cmdk would take
                        // its click and Enter as choosing the thread.
                        <div
                          key={conversation.id}
                          className="flex items-center gap-0.5"
                        >
                          <CommandItem
                            value={`${name} ${conversation.id}`}
                            aria-current={active || undefined}
                            className="min-w-0 flex-1"
                            onSelect={() => {
                              onSelect(conversation.id);
                              setOpen(false);
                            }}
                          >
                            <span className="min-w-0 flex-1">
                              <span
                                className={
                                  active
                                    ? "block truncate font-semibold"
                                    : "block truncate font-medium"
                                }
                              >
                                {name}
                              </span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {formatDateTime(conversation.updatedAt)}
                              </span>
                            </span>
                          </CommandItem>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <HintButton
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                side="left"
                                className="text-muted-foreground"
                                aria-label={t("chat.threadActionsFor", {
                                  name,
                                })}
                              >
                                <MoreHorizontal />
                              </HintButton>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onSelect={() => startRename(conversation)}
                              >
                                <Pencil />
                                {t("chat.rename")}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onSelect={() => {
                                  setOpen(false);
                                  setDeleting(conversation);
                                }}
                              >
                                <Trash2 />
                                {t("ui.delete")}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      );
                    })}
                  </CommandGroup>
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
              commitRename();
            }}
          >
            <DialogHeader>
              <DialogTitle>{t("chat.renameThreadTitle")}</DialogTitle>
              <DialogDescription>
                {renaming &&
                  t("chat.renameFor", { name: threadName(renaming.name, t) })}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="thread-rename">{t("chat.threadName")}</Label>
              <Input
                id="thread-rename"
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
                {t("chat.rename")}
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
              {deleting &&
                t("ui.deleteThreadConfirm", {
                  name: threadName(deleting.name, t),
                })}
            </DialogTitle>
            <DialogDescription>{t("chat.deleteThreadHint")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (deleting) onDelete(deleting.id);
                setDeleting(null);
              }}
            >
              <Trash2 />
              {t("ui.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
