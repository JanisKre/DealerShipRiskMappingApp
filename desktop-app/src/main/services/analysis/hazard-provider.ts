import type {
  NatCatAssessment,
  NatCatApiProvider,
  RiskEvidence,
} from "@shared/types";
import type { WeatherMetrics } from "../hail/weather.service";

/** Adapter contract for a location-level hazard data provider. */
export interface HazardProvider {
  readonly id: string;
  getWeather(lat: number, lon: number): Promise<WeatherMetrics>;
  evidence(): RiskEvidence;
}

/**
 * Provider boundary for licensed catastrophe data. Implementations must
 * normalize vendor-specific payloads before they cross into risk scoring.
 */
export interface NatCatProviderAdapter {
  readonly id: NatCatApiProvider;
  lookup(
    lat: number,
    lon: number,
    perils?: string[],
  ): Promise<NatCatAssessment>;
}
