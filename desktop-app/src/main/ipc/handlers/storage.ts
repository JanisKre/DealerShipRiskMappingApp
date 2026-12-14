import { IPC } from "@shared/ipc-channels";
import {
  deleteConversation,
  listConversations,
  loadConversation,
  saveConversation,
} from "../../db/conversations.repo";
import {
  deleteDashboard,
  listDashboards,
  loadDashboard,
  saveDashboard,
} from "../../db/dashboards.repo";
import {
  deleteSession,
  listSessions,
  loadSession,
  saveSession,
  saveSessionChanges,
} from "../../db/sessions.repo";
import { handle } from "../handle";

/** Stored portfolios (sessions), chat conversations and AI dashboards. */
export function registerStorageHandlers(): void {
  handle(IPC.listSessions, () => listSessions());
  handle(IPC.loadSession, ({ id }) => loadSession(id));
  handle(IPC.saveSession, ({ session }) => ({
    ok: true,
    ...saveSession(session),
  }));
  handle(IPC.saveSessionChanges, (changes) => saveSessionChanges(changes));
  handle(IPC.deleteSession, ({ id }) => {
    deleteSession(id);
    return { ok: true };
  });

  handle(IPC.listConversations, () => listConversations());
  handle(IPC.loadConversation, ({ id }) => loadConversation(id));
  handle(IPC.saveConversation, ({ conversation }) => {
    saveConversation(conversation);
    return { ok: true };
  });
  handle(IPC.deleteConversation, ({ id }) => {
    deleteConversation(id);
    return { ok: true };
  });

  handle(IPC.listDashboards, () => listDashboards());
  handle(IPC.loadDashboard, ({ id }) => loadDashboard(id));
  handle(IPC.saveDashboard, ({ dashboard }) => {
    saveDashboard(dashboard);
    return { ok: true };
  });
  handle(IPC.deleteDashboard, ({ id }) => {
    deleteDashboard(id);
    return { ok: true };
  });
}
