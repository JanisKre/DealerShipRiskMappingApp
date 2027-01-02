// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DRM_DASHBOARD_CATALOG_ID, type A2uiSurface } from "@shared/a2ui";
import type {
  DealerDirectoryChunk,
  DealerDirectoryStatus,
  DealerDirectoryUpdate,
} from "@shared/ipc-schema";
import type { ChatMessage, Conversation, Dashboard } from "@shared/types";
import {
  AT,
  bareSite,
  deferred,
  resetAppStore,
} from "@renderer/test/coreFixtures";
import { installFakeApi } from "@renderer/test/renderWithProviders";
import {
  NEW_CONVERSATION_TITLE,
  useConversationStore,
} from "./conversationStore";
import { rememberedDashboardId, useDashboardStore } from "./dashboardStore";
import { useDealerDirectoryStore } from "./dealerDirectoryStore";
import { useHailModelStore } from "./hailModelStore";
import { useMapStore } from "./mapStore";

type Api = Parameters<typeof installFakeApi>[0];
/** The fake api and the rows it keeps, by id. */
interface Installed<Row> {
  api: ReturnType<typeof installFakeApi>;
  rows: Map<string, Row>;
}

beforeEach(() => {
  localStorage.clear();
  resetAppStore();
  useDashboardStore.setState(useDashboardStore.getInitialState(), true);
  useConversationStore.setState(useConversationStore.getInitialState(), true);
  useDealerDirectoryStore.setState(
    useDealerDirectoryStore.getInitialState(),
    true,
  );
  useMapStore.setState(useMapStore.getInitialState(), true);
});
afterEach(() => vi.restoreAllMocks());

describe("AI dashboards", () => {
  const surface = (title: string): A2uiSurface => ({
    surfaceId: "surface",
    catalogId: DRM_DASHBOARD_CATALOG_ID,
    title,
    components: [{ id: "root", component: "Column", children: [] }],
  });
  const dashboard = (id: string, title = "Hagel im Süden"): Dashboard => ({
    id,
    name: title,
    createdAt: AT,
    updatedAt: AT,
    prompt: "Zeig den Süden",
    surface: surface(title),
  });
  const store = (): ReturnType<typeof useDashboardStore.getState> =>
    useDashboardStore.getState();
  /** The dashboards of the app's database, as the main process keeps them. */
  function install(
    saved: Dashboard[] = [],
    extra: Api = {},
  ): Installed<Dashboard> {
    const rows = new Map(saved.map((d) => [d.id, d]));
    const api = installFakeApi({
      listDashboards: async () =>
        [...rows.values()].map(({ id, name, updatedAt }) => ({
          id,
          name,
          updatedAt,
        })),
      loadDashboard: async (id: string) => rows.get(id) ?? null,
      saveDashboard: async (d: Dashboard) => {
        rows.set(d.id, d);
        return { ok: true };
      },
      deleteDashboard: async (id: string) => {
        rows.delete(id);
        return { ok: true };
      },
      ...extra,
    });
    return { api, rows };
  }

  it("builds a new one from the portfolio's names only and shows it", async () => {
    resetAppStore({
      dealerships: [
        bareSite("Nord", { group: "Gruppe A", salesPartner: "Agentur Nord" }),
      ],
    });
    const { api, rows } = install([], {
      generateDashboard: async () => ({
        ok: true,
        surface: surface("Überblick"),
        repaired: true,
      }),
    });
    const building = store().build("Zeig alles", "create");
    expect(store().building).toBe(true);
    const outcome = await building;
    expect(outcome).toMatchObject({ ok: true, created: true, repaired: true });
    expect(store()).toMatchObject({
      building: false,
      active: { name: "Überblick", prompt: "Zeig alles" },
      list: [{ name: "Überblick" }],
    });
    expect(rows.size).toBe(1);
    expect(rememberedDashboardId()).toBe(store().active?.id);
    const request = api.generateDashboard.mock.calls[0][0];
    expect(request).toMatchObject({
      prompt: "Zeig alles",
      current: null,
      context: {
        locationCount: 1,
        groups: ["Gruppe A"],
        salesPartners: ["Agentur Nord"],
      },
    });
    expect(JSON.stringify(request)).not.toContain("Autohaus Nord");
  });

  it("changes the shown one instead of adding another", async () => {
    const { api } = install([dashboard("d1")], {
      generateDashboard: async () => ({
        ok: true,
        surface: surface("Mit Karte"),
        repaired: false,
      }),
    });
    await store().open("d1");
    const outcome = await store().build("Füge eine Karte hinzu", "edit");
    expect(outcome).toMatchObject({ ok: true, created: false });
    expect(api.generateDashboard).toHaveBeenCalledWith(
      expect.objectContaining({ current: surface("Hagel im Süden") }),
    );
    expect(store().active).toMatchObject({
      id: "d1",
      name: "Mit Karte",
      createdAt: AT,
      prompt: "Zeig den Süden\nFüge eine Karte hinzu",
    });
    expect(store().list).toHaveLength(1);
  });

  it("keeps what is shown when the model gave nothing usable or failed", async () => {
    const issues = [{ path: "components", message: "unknown component" }];
    const { api } = install([dashboard("d1")], {
      generateDashboard: async () => ({ ok: false, issues }),
    });
    await store().open("d1");
    expect(await store().build("Mach es schöner", "edit")).toEqual({
      ok: false,
      issues,
    });
    api.generateDashboard.mockRejectedValueOnce(new Error("offline"));
    await expect(store().build("Noch einmal", "edit")).rejects.toThrow(
      "offline",
    );
    expect(store()).toMatchObject({ building: false, active: { id: "d1" } });
    expect(api.saveDashboard).not.toHaveBeenCalled();
  });

  it("remembers the shown one until the standard dashboard is opened", async () => {
    install([dashboard("d1")]);
    await store().open("d1");
    expect(rememberedDashboardId()).toBe("d1");
    await store().open(null);
    expect(store().active).toBeNull();
    expect(rememberedDashboardId()).toBeNull();
    // One deleted meanwhile is forgotten as well.
    localStorage.setItem("drm-ai-dashboard-active", "gone");
    await store().open("gone");
    expect(store().active).toBeNull();
    expect(rememberedDashboardId()).toBeNull();
  });

  it("works without the browser storage", async () => {
    install([dashboard("d1")]);
    const broken = (): never => {
      throw new Error("denied");
    };
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(broken);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(broken);
    await store().open("d1");
    expect(store().active?.id).toBe("d1");
    expect(rememberedDashboardId()).toBeNull();
  });

  it("saves the starter template as a new dashboard", async () => {
    const { rows } = install();
    const saved = await store().saveNew(surface("Vorlage"), "Startvorlage");
    expect(rows.get(saved.id)).toMatchObject({
      name: "Vorlage",
      prompt: "Startvorlage",
    });
    expect(store().active).toEqual(saved);
    expect(store().list.map((d) => d.id)).toEqual([saved.id]);
  });

  it("renames the shown one and one from the list", async () => {
    const { api, rows } = install([dashboard("d1"), dashboard("d2")]);
    await store().open("d1");
    await store().rename("d1", "  Südliche Standorte ");
    expect(store().active).toMatchObject({
      name: "Südliche Standorte",
      surface: { title: "Südliche Standorte" },
    });
    await store().rename("d2", "Andere");
    expect(rows.get("d2")?.name).toBe("Andere");
    expect(store().active?.id).toBe("d1");

    api.saveDashboard.mockClear();
    await store().rename("d1", "   ");
    await store().rename("gone", "Neu");
    expect(api.saveDashboard).not.toHaveBeenCalled();
    // A figure in the name would read like a result of the app.
    await expect(store().rename("d1", "EAL 120.000 €")).rejects.toThrow(
      "figure-in-name",
    );
  });

  it("shows a new order at once and takes it back when saving fails", async () => {
    const { api } = install([dashboard("d1")]);
    await store().arrange(surface("Ohne Dashboard"));
    expect(api.saveDashboard).not.toHaveBeenCalled();

    await store().open("d1");
    const save = deferred<{ ok: boolean }>();
    api.saveDashboard.mockReturnValueOnce(save.promise);
    const arranging = store().arrange({
      ...surface("Hagel im Süden"),
      surfaceId: "sorted",
    });
    expect(store().active?.surface.surfaceId).toBe("sorted");
    save.reject(new Error("disk full"));
    await expect(arranging).rejects.toThrow("disk full");
    expect(store().active?.surface.surfaceId).toBe("surface");
  });

  it("goes back to the standard dashboard when the shown one is deleted", async () => {
    install([dashboard("d1"), dashboard("d2")]);
    await store().open("d1");
    await store().remove("d2");
    expect(store().active?.id).toBe("d1");
    await store().remove("d1");
    expect(store()).toMatchObject({ active: null, list: [] });
    expect(rememberedDashboardId()).toBeNull();
  });
});

describe("conversations", () => {
  const user = (content: string): ChatMessage => ({ role: "user", content });
  const answer = (content: string): ChatMessage => ({
    role: "assistant",
    content,
  });
  const conversation = (
    id: string,
    name: string,
    messages: ChatMessage[] = [user("Frage")],
  ): Conversation => ({ id, name, createdAt: AT, updatedAt: AT, messages });
  const store = (): ReturnType<typeof useConversationStore.getState> =>
    useConversationStore.getState();
  function install(saved: Conversation[] = []): Installed<Conversation> {
    const rows = new Map(saved.map((c) => [c.id, c]));
    const api = installFakeApi({
      listConversations: async () =>
        [...rows.values()].map(({ id, name, updatedAt }) => ({
          id,
          name,
          updatedAt,
        })),
      loadConversation: async (id: string) => rows.get(id) ?? null,
      saveConversation: async (c: Conversation) => {
        rows.set(c.id, c);
        return { ok: true };
      },
      deleteConversation: async (id: string) => {
        rows.delete(id);
        return { ok: true };
      },
    });
    return { api, rows };
  }

  it("are named after the first real question, not after a greeting", async () => {
    const { rows } = install();
    store().newConversation();
    const id = store().activeId!;
    await store().persistActive();
    expect(rows.size).toBe(0);

    store().appendMessage(user("Hallo"));
    await store().persistActive();
    expect(rows.get(id)?.name).toBe("Hallo");
    store().appendMessage(answer("Guten Tag"));
    store().appendMessage(user("Welche Standorte liegen in Hagelzone fünf?"));
    await store().persistActive();
    expect(rows.get(id)).toMatchObject({
      name: "Welche Standorte liegen in Hagelzone fün…",
      messages: [{}, {}, {}],
    });
    expect(store().list).toHaveLength(1);
  });

  it("get an id with the first message when none was started", async () => {
    const { rows } = install();
    store().appendMessage(user("Wie hoch ist die EAL?"));
    await store().persistActive();
    expect([...rows.keys()]).toEqual([store().activeId]);
    expect(store().activeName).toBe("Wie hoch ist die EAL?");
  });

  it("open from the list; a missing one leaves the current one", async () => {
    install([conversation("c1", "Hallo"), conversation("c2", "Hagel")]);
    await store().loadList();
    expect(store().list.map((c) => c.id)).toEqual(["c1", "c2"]);
    await store().selectConversation("c1");
    expect(store()).toMatchObject({ activeId: "c1", activeNameAuto: true });
    await store().selectConversation("c2");
    expect(store()).toMatchObject({
      activeName: "Hagel",
      activeNameAuto: false,
    });
    await store().selectConversation("gone");
    expect(store().activeId).toBe("c2");
  });

  it("keep a name given by the user", async () => {
    const { api, rows } = install([conversation("c1", "Alt")]);
    store().newConversation();
    const id = store().activeId!;
    await store().renameConversation(id, "  Mein Thema ");
    expect(api.saveConversation).not.toHaveBeenCalled();
    store().appendMessage(user("Eine ganz andere Frage"));
    await store().persistActive();
    expect(rows.get(id)?.name).toBe("Mein Thema");
    await store().renameConversation(id, "Neues Thema");
    expect(rows.get(id)?.name).toBe("Neues Thema");

    await store().renameConversation("c1", " Anders ");
    expect(rows.get("c1")?.name).toBe("Anders");
    await store().renameConversation("c1", "  ");
    await store().renameConversation("gone", "Egal");
    expect([...rows.values()].map((c) => c.name)).toEqual([
      "Anders",
      "Neues Thema",
    ]);
  });

  it("replace the streamed answer and drop it for another try", () => {
    install();
    store().replaceLast("nichts da");
    expect(store().messages).toEqual([]);
    store().appendMessage(user("Frage"));
    store().appendMessage(answer(""));
    store().replaceLast("Die Antwort");
    expect(store().messages).toEqual([user("Frage"), answer("Die Antwort")]);
    store().truncateAfterLastUser();
    expect(store().messages).toEqual([user("Frage")]);
  });

  it("start afresh when the open one is deleted", async () => {
    install([conversation("c1", "Hagel"), conversation("c2", "Sturm")]);
    await store().selectConversation("c1");
    await store().deleteConversation("c2");
    expect(store().activeId).toBe("c1");
    await store().deleteConversation("c1");
    expect(store()).toMatchObject({
      activeId: null,
      activeName: NEW_CONVERSATION_TITLE,
      messages: [],
      list: [],
    });
  });
});

describe("the dealer directory", () => {
  const status: DealerDirectoryStatus = {
    release: "2026-12-17.0",
    retrievedAt: AT,
    count: 1200,
  };
  const update: DealerDirectoryUpdate = {
    latestRelease: "2026-12-17.0",
    checkedAt: AT,
    updateAvailable: true,
  };
  const store = (): ReturnType<typeof useDealerDirectoryStore.getState> =>
    useDealerDirectoryStore.getState();

  it("knows its state and whether a newer release exists", async () => {
    installFakeApi({
      dealerDirectoryStatus: async () => status,
      dealerDirectoryUpdate: async () => update,
    });
    await store().loadStatus();
    expect(store()).toMatchObject({ status, update });
  });

  it("counts as never loaded when its state cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const api = installFakeApi({
      dealerDirectoryStatus: async () => {
        throw new Error("no database");
      },
    });
    await store().loadStatus();
    expect(store().status).toBeNull();
    expect(api.dealerDirectoryUpdate).not.toHaveBeenCalled();

    api.dealerDirectoryStatus.mockResolvedValue(status);
    api.dealerDirectoryUpdate.mockRejectedValue(new Error("offline"));
    await store().loadStatus();
    expect(store()).toMatchObject({ status, update: null });
  });

  it("shows the progress of a refresh and its result", () => {
    let send!: (chunk: DealerDirectoryChunk) => void;
    const stop = vi.fn();
    const api = installFakeApi({
      refreshDealerDirectory: (onChunk) => {
        send = onChunk;
        return stop;
      },
    });
    useDealerDirectoryStore.setState({ update, error: "früher" });
    store().startRefresh();
    store().startRefresh();
    expect(api.refreshDealerDirectory).toHaveBeenCalledOnce();
    expect(store()).toMatchObject({ running: true, error: null });
    const progress: DealerDirectoryChunk = {
      type: "progress",
      phase: "read",
      doneRowGroups: 1,
      totalRowGroups: 4,
      found: 300,
    };
    send(progress);
    expect(store().progress).toEqual(progress);
    send({ type: "done", status });
    expect(store()).toMatchObject({
      running: false,
      progress: null,
      status,
      update: { updateAvailable: false },
    });

    store().startRefresh();
    send({ type: "error", message: "disk full" });
    expect(store()).toMatchObject({ running: false, error: "disk full" });

    store().startRefresh();
    store().cancelRefresh();
    expect(stop).toHaveBeenCalledOnce();
    expect(store().running).toBe(false);
    // Nothing runs any more: a second click reaches no old download.
    store().cancelRefresh();
    expect(stop).toHaveBeenCalledOnce();
  });
});

describe("map settings", () => {
  const store = (): ReturnType<typeof useMapStore.getState> =>
    useMapStore.getState();

  it("release an image pinned for one location when another is opened", () => {
    store().setPinnedWayback(
      { release: 10, publishedAt: "2024-05-01" },
      "Nord",
    );
    store().setUseCountedImage(false);
    store().releasePinForSite("Nord");
    expect(store().pinnedWayback).not.toBeNull();
    store().releasePinForSite("Süd");
    expect(store()).toMatchObject({
      pinnedWayback: null,
      pinnedForSite: null,
      useCountedImage: true,
    });
    // Without a pin the user's choice of image stays.
    store().setUseCountedImage(false);
    store().releasePinForSite("Nord");
    expect(store().useCountedImage).toBe(false);
  });

  it("toggle layers and panels and keep the rest", () => {
    const before = store().layers;
    store().toggleLayer("boundaries");
    expect(store().layers).toEqual({
      ...before,
      boundaries: !before.boundaries,
    });
    store().setLayers({ boundaries: before.boundaries });
    expect(store().layers).toEqual(before);
    store().toggleLocationsPanel();
    store().toggleChatPanel();
    expect(store()).toMatchObject({
      locationsPanelOpen: false,
      chatPanelOpen: false,
    });
    store().setChatPanelOpen(true);
    expect(store().chatPanelOpen).toBe(true);
  });

  it("keep the view with the portfolio it belongs to", () => {
    store().saveView([50, 9], 12, "p1");
    expect(store().view).toEqual({
      center: [50, 9],
      zoom: 12,
      sessionId: "p1",
    });
    store().saveView([51, 9], 7);
    expect(store().view).toEqual({ center: [51, 9], zoom: 7 });
  });

  it("open and close the detail of a location", () => {
    store().openDetailDialog("Nord");
    expect(store().detailDialogId).toBe("Nord");
    store().closeDetailDialog();
    expect(store().detailDialogId).toBeNull();
  });
});

describe("the hail model", () => {
  it("keeps the last known state when it cannot be read", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    installFakeApi({
      hailModelStatus: async () => {
        throw new Error("no file");
      },
    });
    useHailModelStore.setState({ status: null });
    await useHailModelStore.getState().refresh();
    expect(useHailModelStore.getState().status).toBeNull();
  });
});
