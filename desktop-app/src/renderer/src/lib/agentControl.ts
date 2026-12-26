import {
  APP_VIEW_ROUTES,
  resolveLocationRef,
  viewOfRoute,
  type AgentCommand,
  type AgentCommandResult,
  type AppState as WindowState,
} from "@shared/agent-control";
import { geocodePrecision } from "@renderer/components/upload/importPreview";
import {
  isValidChange,
  proposalBasis,
  type ProposalChange,
} from "@shared/proposals";
import type { AppState } from "@renderer/store/appStore";
import { markAnalysis } from "@renderer/store/app/helpers";

/**
 * Carries out a remote-control command from the agent gateway (MCP) in the
 * window, with the same store actions the buttons use. Kept free of React
 * and of the stores themselves so it is unit-tested on its own; the bridge
 * component (`AgentControlBridge`) supplies the live stores and the router.
 *
 * Nothing here takes a path or a URL: a command names a saved portfolio,
 * locations of the open portfolio and a page. Only a proposed change carries
 * values, and it lands on the user's list, not in the data.
 */

type AppActions = Pick<
  AppState,
  | "sessionId"
  | "sessionName"
  | "dealerships"
  | "selectedId"
  | "analyzing"
  | "progress"
  | "pendingAnalysis"
  | "analysisErrors"
  | "switchSession"
  | "select"
  | "reanalyzeDealerships"
  | "resumeAnalysis"
  | "retryFailedAnalyses"
  | "cancelAnalysis"
  | "failedInputs"
  | "addProposals"
>;

export interface ControlDeps {
  /** Current state and actions of the app store. */
  app: () => AppActions;
  /** Whether the open portfolio is saved and unchanged since. */
  isSaved: () => boolean;
  detailDialogId: () => string | null;
  openDetailDialog: (id: string) => void;
  pathname: () => string;
  navigate: (route: string) => void;
  listPortfolios: () => Promise<Array<{ id: string }>>;
  /** The first hit for an address, ranked with the location's name. */
  findAddress?: (
    address: string,
    name: string,
  ) => Promise<{ lat: number; lon: number; label: string } | null>;
  /** The screening run (lib/screeningRun.ts); missing in tests without it. */
  screening?: {
    state: () => NonNullable<WindowState["screening"]>;
    /** False when refused (a run or an analysis is running). */
    start: (siteQuestions: boolean) => boolean;
    stop: () => void;
  };
}

export function readWindowState(deps: ControlDeps): WindowState {
  const s = deps.app();
  const selected = s.dealerships.find((d) => d.id === s.selectedId);
  return {
    view: viewOfRoute(deps.pathname()),
    portfolio: {
      id: s.sessionId,
      name: s.sessionName.slice(0, 300),
      locations: s.dealerships.length,
      analyzed: s.dealerships.filter((d) => d.risk != null).length,
      saved: deps.isSaved(),
    },
    selectedLocation: selected
      ? { id: selected.id, name: selected.name.slice(0, 300) }
      : null,
    detailsOpenFor: deps.detailDialogId(),
    analysis: {
      running: s.analyzing,
      done: s.progress?.done ?? 0,
      total: s.progress?.total ?? 0,
      waiting: s.analyzing ? 0 : s.pendingAnalysis.length,
      failed: Object.keys(s.analysisErrors).length,
      startedAt: s.progress?.startedAt ?? 0,
    },
    ...(deps.screening ? { screening: deps.screening.state() } : {}),
  };
}

/** A started run reports its own errors in the app; here it must not reject. */
function inBackground(run: Promise<unknown>): void {
  run.catch((error: unknown) => {
    console.error("Analysis started by remote control failed:", error);
  });
}

/**
 * Puts another program's change on the user's list. Nothing at the location
 * changes; the user accepts or rejects it in the app.
 */
async function propose(
  command: Extract<AgentCommand, { type: "proposeChange" }>,
  deps: ControlDeps,
): Promise<{ added: number } | Extract<AgentCommandResult, { ok: false }>> {
  const s = deps.app();
  // Imported rows without a place can be meant as well.
  const stored = new Set(s.dealerships.map((d) => d.id));
  const targets = [
    ...s.dealerships,
    ...s.pendingAnalysis.filter((p) => !stored.has(p.id)),
    ...Object.values(s.failedInputs).filter((p) => !stored.has(p.id)),
  ];
  const match = resolveLocationRef(
    [...new Map(targets.map((x) => [x.id, x])).values()],
    command.location,
  );
  if ("error" in match)
    return {
      ok: false,
      error: match.error,
      detail: command.location.slice(0, 300),
    };
  const target = match.found;
  let change: ProposalChange;
  if (command.change.kind === "address") {
    const { address } = command.change;
    const hit = await deps.findAddress?.(address, target.name);
    if (!hit) return { ok: false, error: "addressNotFound" };
    change = {
      kind: "address",
      address,
      lat: hit.lat,
      lon: hit.lon,
      exact: geocodePrecision(address, hit.label).kind === "exact",
    };
  } else change = command.change;
  if (!isValidChange(change)) return { ok: false, error: "invalidChange" };
  if (change.kind === "reanalyse" && !stored.has(target.id))
    return { ok: false, error: "invalidChange" };
  const added = await s.addProposals([
    {
      id: crypto.randomUUID(),
      siteId: target.id,
      at: new Date().toISOString(),
      source: "agent",
      ...(command.by ? { by: command.by } : {}),
      change,
      ...(command.reason ? { reason: command.reason } : {}),
      basis: proposalBasis(change, target),
      status: "open",
    },
  ]);
  return { added };
}

export async function executeAgentCommand(
  command: AgentCommand,
  deps: ControlDeps,
): Promise<AgentCommandResult> {
  const done = (started?: number): AgentCommandResult => ({
    ok: true,
    state: readWindowState(deps),
    ...(started == null ? {} : { started }),
  });
  const s = deps.app();
  switch (command.type) {
    case "getState":
      return done();

    case "openPortfolio": {
      if (command.portfolioId === s.sessionId) return done();
      if (s.analyzing) return { ok: false, error: "analysisRunning" };
      const saved = await deps.listPortfolios();
      if (!saved.some((p) => p.id === command.portfolioId)) {
        return {
          ok: false,
          error: "unknownPortfolio",
          detail: command.portfolioId.slice(0, 300),
        };
      }
      await s.switchSession(command.portfolioId);
      // The portfolio could not be loaded although it is listed.
      if (deps.app().sessionId !== command.portfolioId) {
        return { ok: false, error: "failed" };
      }
      return done();
    }

    case "showLocation": {
      const match = resolveLocationRef(s.dealerships, command.location);
      if ("error" in match) {
        return {
          ok: false,
          error: match.error,
          detail: command.location.slice(0, 300),
        };
      }
      // The map and the detail dialog live on the workspace page.
      if (viewOfRoute(deps.pathname()) !== "map") {
        deps.navigate(APP_VIEW_ROUTES.map);
      }
      s.select(match.found.id);
      if (command.details) deps.openDetailDialog(match.found.id);
      return done();
    }

    case "openView":
      deps.navigate(APP_VIEW_ROUTES[command.view]);
      return done();

    case "startAnalysis": {
      if (s.analyzing) return { ok: false, error: "analysisRunning" };
      if (command.locations) {
        const ids = new Set<string>();
        for (const ref of command.locations) {
          const match = resolveLocationRef(s.dealerships, ref);
          if ("error" in match) {
            return { ok: false, error: match.error, detail: ref.slice(0, 300) };
          }
          ids.add(match.found.id);
        }
        markAnalysis({ origin: "agent" });
        inBackground(s.reanalyzeDealerships([...ids]));
        return done(ids.size);
      }
      if (command.scope === "all") {
        if (s.dealerships.length === 0) {
          return { ok: false, error: "nothingToAnalyse" };
        }
        markAnalysis({ origin: "agent" });
        inBackground(s.reanalyzeDealerships(s.dealerships.map((d) => d.id)));
        return done(s.dealerships.length);
      }
      // Unanalysed: an interrupted import first, then failed locations,
      // then locations that never got a result.
      if (s.pendingAnalysis.length > 0) {
        const waiting = s.pendingAnalysis.length;
        markAnalysis({ origin: "agent" });
        inBackground(s.resumeAnalysis());
        return done(waiting);
      }
      const failed = Object.keys(s.analysisErrors).length;
      if (failed > 0) {
        markAnalysis({ origin: "agent" });
        inBackground(s.retryFailedAnalyses());
        return done(failed);
      }
      const open = s.dealerships.filter((d) => d.risk == null).map((d) => d.id);
      if (open.length === 0) return { ok: false, error: "nothingToAnalyse" };
      markAnalysis({ origin: "agent" });
      inBackground(s.reanalyzeDealerships(open));
      return done(open.length);
    }

    case "stopAnalysis": {
      const screening = deps.screening?.state().running ?? false;
      if (!s.analyzing && !screening)
        return { ok: false, error: "noAnalysisRunning" };
      if (screening) deps.screening?.stop();
      else s.cancelAnalysis();
      return done();
    }

    case "proposeChange": {
      const outcome = await propose(command, deps);
      if ("ok" in outcome) return outcome;
      return {
        ok: true,
        state: readWindowState(deps),
        proposed: outcome.added,
      };
    }

    case "runScreening": {
      if (!deps.screening) return { ok: false, error: "failed" };
      if (s.analyzing || deps.screening.state().running)
        return { ok: false, error: "analysisRunning" };
      if (s.dealerships.length === 0)
        return { ok: false, error: "nothingToAnalyse" };
      if (!deps.screening.start(command.siteQuestions))
        return { ok: false, error: "analysisRunning" };
      return done();
    }
  }
}
