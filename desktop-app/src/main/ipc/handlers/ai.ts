import { IPC } from "@shared/ipc-channels";
import { clearAiLog, getAiLogEntry, listAiLog } from "../../db/ai-log.repo";
import { suggestAddressRepairs } from "../../services/ai/address-repair.service";
import {
  agentGatewayStatus,
  answerAgentCommand,
  copyGatewaySetup,
  rotateAgentGatewayToken,
  saveClaudeDesktopPackage,
} from "../../services/ai/agent-gateway/gateway.service";
import { exportAiLog } from "../../services/ai/ai-log-export.service";
import {
  aiRunUsage,
  withAiRun,
  withAiSite,
} from "../../services/ai/ai-log.service";
import {
  answerSiteQuestions,
  currentEngine,
  engineTarget,
  localDecisionModels,
  testDecisionEngine,
  engineStaysLocal,
} from "../../services/ai/decision.service";
import { rememberExport } from "../../services/io/exported-files";
import {
  AGENT_PROMPT_IDS,
  draftScenario,
  extractQuestionnaireAnswers,
  planChatTools,
  proposeReviewOrder,
  suggestColumnMapping,
  translateGoal,
  translatePortfolioQuery,
  writeEvidenceMemo,
} from "../../services/ai/llm-agents.service";
import { readReplyPhotos } from "../../services/ai/reply-photos.service";
import {
  cancelLlmRequest,
  withCancellable,
} from "../../services/ai/llm-cancel";
import { goalPlanScore } from "@shared/goal-plan";
import { captureAiModel } from "../../services/ai/llm-client";
import {
  classifyChatIntent,
  generateDashboardSurface,
} from "../../services/ai/llm.service";
import {
  listMcpServerTools,
  mcpChatLookup,
} from "../../services/ai/mcp-client.service";
import {
  getSettings,
  setDecisionApiKey,
  setMcpServerToken,
} from "../../services/core/settings.service";
import {
  boundaryOpinion,
  checkSite,
} from "../../services/ai/site-check.service";
import {
  listExamples,
  removeExample,
  setExample,
} from "../../services/ai/site-examples.service";
import { handle, mainWindow } from "../handle";

/**
 * The optional AI layer: chat helpers, agents, the AI record book, the agent
 * gateway, MCP servers, site checks and site-question engines. Streams are
 * in `./streams.ts`.
 */
export function registerAiHandlers(): void {
  handle(IPC.llmChatIntent, async ({ message, dashboardTitle }) => ({
    intent: await classifyChatIntent(message, dashboardTitle),
  }));
  handle(IPC.llmReviewPlan, ({ items }) => proposeReviewOrder(items));
  handle(IPC.llmScenarioDraft, ({ description, fallbackName }) =>
    draftScenario(description, fallbackName),
  );
  handle(IPC.llmChatTools, async ({ question, locations, selectedId }) => ({
    calls: await planChatTools(question, locations, selectedId),
  }));
  handle(IPC.llmColumnMapping, ({ columns, requestId }) =>
    withCancellable(requestId, (signal) =>
      suggestColumnMapping(columns, signal),
    ),
  );
  handle(IPC.llmAddressRepair, ({ rows, consentOrigin, requestId }) =>
    withCancellable(requestId, (signal) =>
      suggestAddressRepairs(rows, consentOrigin, signal),
    ),
  );
  handle(IPC.llmDashboardSurface, ({ prompt, current, context }) =>
    generateDashboardSurface(prompt, current, context),
  );

  handle(IPC.aiLogList, ({ offset }) => listAiLog(offset));
  handle(IPC.aiLogGet, ({ id }) => getAiLogEntry(id));
  handle(IPC.aiLogClear, () => {
    clearAiLog();
    return { ok: true };
  });
  handle(IPC.aiLogExport, async (request) => ({
    path: rememberExport(
      await exportAiLog(mainWindow(), request?.format ?? "json"),
    ),
  }));

  handle(IPC.gatewayStatus, () => agentGatewayStatus());
  handle(IPC.gatewayRotateToken, () => rotateAgentGatewayToken());
  handle(IPC.gatewayCopySetup, ({ text }) => ({ ok: copyGatewaySetup(text) }));
  handle(IPC.gatewaySaveDesktopPackage, async () => ({
    path: rememberExport(await saveClaudeDesktopPackage(mainWindow())),
  }));
  handle(IPC.agentCommandResult, ({ id, result }) => ({
    ok: answerAgentCommand(id, result),
  }));

  handle(IPC.mcpServerTools, ({ serverId }) => listMcpServerTools(serverId));
  handle(IPC.mcpSetServerToken, ({ serverId, token }) => {
    // A token belongs to a server the user connected.
    if (!(getSettings().mcpServers ?? []).some((s) => s.id === serverId))
      throw new Error("Unknown MCP server");
    setMcpServerToken(serverId, token);
    return { ok: true };
  });
  handle(IPC.mcpChatLookup, ({ question }) => mcpChatLookup(question));

  handle(IPC.llmSiteCheck, ({ siteId, lat, lon, boundary, history }) =>
    withAiSite(siteId, () => checkSite(lat, lon, boundary, history)),
  );
  handle(IPC.llmBoundaryOpinion, ({ siteId, lat, lon, boundary }) =>
    withAiSite(siteId, () => boundaryOpinion(lat, lon, boundary)),
  );
  handle(IPC.decisionsAnswer, ({ siteId, lat, lon, boundary, engine, runId }) =>
    withAiRun(runId, () =>
      withAiSite(siteId, () => answerSiteQuestions(lat, lon, boundary, engine)),
    ),
  );
  handle(IPC.aiRunUsage, ({ runId }) => aiRunUsage(runId));
  handle(IPC.decisionsExamples, () => listExamples());
  handle(IPC.decisionsSetExample, (request) => setExample(request));
  handle(IPC.decisionsRemoveExample, ({ question }) => removeExample(question));
  handle(IPC.decisionsTest, ({ engine }) => testDecisionEngine(engine));
  handle(IPC.decisionsEngine, async () => {
    let engine: ReturnType<typeof currentEngine> | null;
    try {
      engine = currentEngine();
    } catch {
      engine = null;
    }
    if (!engine) return { engine: null, model: "", local: false };
    let model = "";
    try {
      model = engineTarget(engine).model;
    } catch {
      // Not set up completely; the section says so when it runs.
    }
    return { engine, model, local: await engineStaysLocal(engine, model) };
  });
  handle(IPC.decisionsLocalModels, () => localDecisionModels());
  handle(IPC.decisionsSetKey, ({ kind, key }) => {
    setDecisionApiKey(kind, key);
    return { ok: true };
  });
  // The model is returned so an adopted text can name it.
  handle(IPC.llmEvidenceMemo, async ({ dealership, parameters, requestId }) => {
    const { result, model } = await captureAiModel(() =>
      withCancellable(requestId, (signal) =>
        writeEvidenceMemo(dealership, parameters, signal),
      ),
    );
    return {
      ...result,
      ...(model ? { model } : {}),
      // Stored with a commentary taken into the site report.
      promptId: AGENT_PROMPT_IDS.evidenceMemo,
    };
  });
  handle(
    IPC.llmQuestionnaireAnswers,
    async ({ siteId, questions, reply, requestId }) => {
      const { result, model } = await captureAiModel(() =>
        withAiSite(siteId, () =>
          withCancellable(requestId, (signal) =>
            extractQuestionnaireAnswers(questions, reply, signal),
          ),
        ),
      );
      return { answers: result, ...(model ? { model } : {}) };
    },
  );
  handle(
    IPC.llmReplyPhotos,
    async ({ siteId, questions, photos, requestId }) => {
      const { result, model } = await captureAiModel(() =>
        withAiSite(siteId, () =>
          withCancellable(requestId, (signal) =>
            readReplyPhotos(questions, photos, signal),
          ),
        ),
      );
      return { findings: result, ...(model ? { model } : {}) };
    },
  );
  handle(IPC.llmPortfolioQuery, async ({ question, context, requestId }) => ({
    query: await withCancellable(requestId, (signal) =>
      translatePortfolioQuery(question, context, signal),
    ),
  }));
  handle(IPC.llmGoalPlan, async ({ sentence, context, requestId }) => {
    // Only a model that passed the evaluation set (shared/goal-plan.ts).
    if (!goalPlanScore(getSettings().llm))
      throw new Error("The configured model was not measured for goals");
    return {
      plan: await withCancellable(requestId, (signal) =>
        translateGoal(sentence, context, signal),
      ),
    };
  });
  handle(IPC.llmCancel, ({ requestId }) => ({
    ok: cancelLlmRequest(requestId),
  }));
}
