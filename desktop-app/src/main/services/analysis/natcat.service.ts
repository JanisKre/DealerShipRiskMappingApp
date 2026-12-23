import {
  composeNatCat,
  effectiveNatCatRouting,
  natCatFailure,
  sourcesToQuery,
  type NatCatFailure,
} from "@shared/natcat-routing";
import type { NatCatConnectorTest } from "@shared/ipc-schema";
import {
  PERILS,
  type NatCatApiProvider,
  type NatCatAssessment,
} from "@shared/types";
import { fetchHazardApiAssessment } from "./hazard-api.service";
import {
  getNatCatApiKey,
  getSettings,
  natCatKeyOtherOrigin,
} from "../core/settings.service";

/**
 * Resolves the hail assessment of one location from the NatCat source chosen
 * in the settings. A failed source falls back to the screening model; it
 * never aborts the analysis.
 */
export async function resolveNatCat(
  lat: number,
  lon: number,
): Promise<NatCatAssessment | undefined> {
  return (await resolveNatCatSource(lat, lon)).natCat;
}

/**
 * `resolveNatCat` plus, when the chosen provider delivered no hail value,
 * which provider failed and why: the risk then records the fallback to
 * screening instead of looking like a deliberate screening score.
 */
export async function resolveNatCatSource(
  lat: number,
  lon: number,
): Promise<{ natCat?: NatCatAssessment; failure?: NatCatFailure }> {
  const routing = effectiveNatCatRouting(getSettings().natCat);
  const providers = sourcesToQuery(routing);
  const settled = await Promise.allSettled(
    providers.map((provider) => lookup(provider, lat, lon, routing)),
  );
  const results: Partial<Record<NatCatApiProvider, NatCatAssessment | Error>> =
    {};
  settled.forEach((outcome, i) => {
    const provider = providers[i];
    if (outcome.status === "fulfilled") {
      results[provider] = outcome.value;
    } else {
      const error =
        outcome.reason instanceof Error
          ? outcome.reason
          : new Error(String(outcome.reason));
      console.warn(`NatCat lookup failed (${provider}); falling back`, error);
      results[provider] = error;
    }
  });
  const natCat = composeNatCat({ routing, results });
  const failure = natCatFailure({ routing, results });
  return {
    ...(natCat ? { natCat } : {}),
    ...(failure ? { failure } : {}),
  };
}

async function lookup(
  provider: NatCatApiProvider,
  lat: number,
  lon: number,
  routing = effectiveNatCatRouting(getSettings().natCat),
): Promise<NatCatAssessment> {
  const endpoint = routing.connectors[provider]?.endpoint;
  if (!endpoint) throw new Error(`${provider} is not connected`);
  const apiKey = getNatCatApiKey(provider);
  if (!apiKey) {
    const other = natCatKeyOtherOrigin(provider);
    throw new Error(
      other
        ? `${provider} API key was saved for ${other}; enter the key for the new address in the settings`
        : `${provider} API key is not configured`,
    );
  }
  return fetchHazardApiAssessment(lat, lon, { provider, endpoint, apiKey }, [
    ...PERILS,
  ]);
}

/** Reference location for connection tests: Frankfurt am Main. */
const TEST_LOCATION = { lat: 50.1109, lon: 8.6821 };

/**
 * Checks a connector with one lookup at a fixed reference location and
 * reports which perils the endpoint answered — so a contract mismatch shows
 * up in the settings, not during a portfolio analysis.
 */
export async function testNatCatConnector(
  provider: NatCatApiProvider,
): Promise<NatCatConnectorTest> {
  const started = Date.now();
  try {
    const assessment = await lookup(
      provider,
      TEST_LOCATION.lat,
      TEST_LOCATION.lon,
    );
    const perils = assessment.hazards.map((h) => h.peril);
    // The app reads hail only: an endpoint that answers without a hail
    // value would test green and then never be used.
    if (!perils.includes("hail")) {
      return {
        ok: false,
        perils,
        message: `The endpoint answered without a hail value (${perils.join(", ") || "no perils"}).`,
        latencyMs: Date.now() - started,
      };
    }
    return { ok: true, perils, latencyMs: Date.now() - started };
  } catch (error) {
    return {
      ok: false,
      perils: [],
      message: (error instanceof Error ? error.message : String(error)).slice(
        0,
        300,
      ),
      latencyMs: Date.now() - started,
    };
  }
}
