import { IPC } from "@shared/ipc-channels";
import { syncAgentGateway } from "../../services/ai/agent-gateway/gateway.service";
import { configureCustomOverpass } from "../../services/boundary/overpass-client";
import {
  getGgufFiles,
  searchGgufModels,
} from "../../services/ai/huggingface.service";
import {
  detectLocalRuntimes,
  listLlmModels,
  testLlmConnection,
} from "../../services/ai/llm.service";
import {
  deleteLlmApiKey,
  deleteNatCatApiKey,
  getSettings,
  setLlmApiKey,
  setNatCatApiKey,
  setSettings,
  setWeatherApiKey,
} from "../../services/core/settings.service";
import { handle } from "../handle";

/**
 * Settings and the key store (keys go in, never out), plus the AI provider
 * setup: connection test, model list, local runtimes, Hugging Face search.
 */
export function registerSettingsHandlers(): void {
  handle(IPC.llmTestConnection, () => testLlmConnection());
  handle(IPC.llmListModels, () => listLlmModels());
  handle(IPC.llmDetectLocal, () => detectLocalRuntimes());
  handle(IPC.hfSearchModels, ({ query, sort }) =>
    searchGgufModels(query, sort),
  );
  handle(IPC.hfModelFiles, ({ repoId }) => getGgufFiles(repoId));

  handle(IPC.getSettings, () => getSettings());
  handle(IPC.setSettings, ({ settings }) => {
    const saved = setSettings(settings);
    configureCustomOverpass(saved.overpassUrl);
    if (settings.agentGateway !== undefined) void syncAgentGateway();
    return saved;
  });
  handle(IPC.setLlmApiKey, ({ provider, apiKey }) => {
    setLlmApiKey(provider, apiKey);
    return { ok: true };
  });
  handle(IPC.deleteLlmApiKey, ({ provider }) => {
    deleteLlmApiKey(provider);
    return { ok: true };
  });
  handle(IPC.setNatCatApiKey, ({ provider, apiKey }) => {
    setNatCatApiKey(provider, apiKey);
    return { ok: true };
  });
  handle(IPC.deleteNatCatApiKey, ({ provider }) => {
    deleteNatCatApiKey(provider);
    return { ok: true };
  });
  handle(IPC.weatherSetApiKey, ({ apiKey }) => {
    setWeatherApiKey(apiKey);
    return { ok: true };
  });
}
