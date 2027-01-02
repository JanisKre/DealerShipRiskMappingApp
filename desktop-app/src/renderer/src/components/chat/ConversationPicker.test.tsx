// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import {
  click,
  openMenu,
  renderApp,
  settle,
  type,
} from "@renderer/test/settingsFixtures";
import { NEW_CONVERSATION_TITLE } from "@renderer/store/conversationStore";
import { ConversationPicker } from "./ConversationPicker";

const THREADS = [
  { id: "a", name: "Hagel im Norden", updatedAt: "2026-03-02T09:00:00.000Z" },
  {
    id: "b",
    name: NEW_CONVERSATION_TITLE,
    updatedAt: "2026-03-01T09:00:00.000Z",
  },
];

const onSelect = vi.fn<(id: string) => void>();
const onRename = vi.fn<(id: string, name: string) => void>();
const onDelete = vi.fn<(id: string) => void>();

beforeEach(() => {
  for (const fn of [onSelect, onRename, onDelete]) fn.mockReset();
});

function open(conversations = THREADS): void {
  renderApp(
    <ConversationPicker
      conversations={conversations}
      activeId="a"
      activeName="Hagel im Norden"
      onSelect={onSelect}
      onRename={onRename}
      onDelete={onDelete}
    />,
  );
  click("button", "Hagel im Norden – Konversation wechseln");
}

async function choose(thread: string, action: string): Promise<void> {
  openMenu(screen.getByRole("button", { name: `Aktionen für ${thread}` }));
  fireEvent.click(await screen.findByRole("menuitem", { name: action }));
  await settle();
}

describe("ConversationPicker", () => {
  it("lists the conversations, marks the open one and opens another", async () => {
    open();
    const active = screen.getByRole("option", { name: /Hagel im Norden/ });
    expect(active.getAttribute("aria-current")).toBe("true");
    // An unnamed one is listed in the user's language.
    fireEvent.click(screen.getByRole("option", { name: /Neue Konversation/ }));
    expect(onSelect).toHaveBeenCalledWith("b");
    await settle();
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("finds a conversation by its name and says when there is none", () => {
    open();
    const search = screen.getByPlaceholderText("Konversationen durchsuchen…");
    type(search, "Norden");
    expect(screen.getAllByRole("option")).toHaveLength(1);
    type(search, "xyz");
    expect(screen.queryByRole("option")).toBeNull();
    expect(screen.getByText("Keine Treffer.")).toBeTruthy();
  });

  it("says that there are none yet", () => {
    open([]);
    expect(screen.getByText("Noch keine Konversationen.")).toBeTruthy();
  });

  it("renames with a trimmed name and refuses an empty one", async () => {
    open();
    await choose("Hagel im Norden", "Umbenennen");
    const field = screen.getByLabelText("Name");
    expect(field).toHaveProperty("value", "Hagel im Norden");

    type(field, "   ");
    expect(screen.getByText("Einen Namen eingeben.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Umbenennen" })).toHaveProperty(
      "disabled",
      true,
    );
    fireEvent.submit(field);
    expect(onRename).not.toHaveBeenCalled();

    type(field, "  Nordregion ");
    fireEvent.submit(field);
    expect(onRename).toHaveBeenCalledWith("a", "Nordregion");
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("deletes only after the question was confirmed", async () => {
    open();
    await choose("Hagel im Norden", "Löschen");
    expect(screen.getByText("„Hagel im Norden“ löschen?")).toBeTruthy();
    click("button", "Abbrechen");
    await settle();
    expect(onDelete).not.toHaveBeenCalled();

    click("button", "Hagel im Norden – Konversation wechseln");
    await choose("Hagel im Norden", "Löschen");
    click("button", "Löschen");
    expect(onDelete).toHaveBeenCalledWith("a");
  });

  it("keeps the name when renaming is cancelled", async () => {
    open();
    await choose("Hagel im Norden", "Umbenennen");
    click("button", "Abbrechen");
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onRename).not.toHaveBeenCalled();
  });
});
