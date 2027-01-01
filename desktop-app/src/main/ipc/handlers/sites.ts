import { IPC } from "@shared/ipc-channels";
import {
  analyzeDealership,
  recountVehicles,
  sweepVehiclesOnImage,
} from "../../services/analysis/analyze.service";
import { detectBoundary } from "../../services/boundary/boundary.service";
import { buildingOverlayAt } from "../../services/imagery/detection/roof-mask.service";
import { geocode } from "../../services/search/geocoding.service";
import {
  resolveNatCat,
  testNatCatConnector,
} from "../../services/analysis/natcat.service";
import { getOsmDetails } from "../../services/search/osmDetails.service";
import {
  parcelsAround,
  parcelsForAddress,
} from "../../services/parcels/parcel-picker.service";
import { placesAutocomplete } from "../../services/search/places.service";
import { scoreRisk } from "../../services/analysis/risk.service";
import { handle } from "../handle";

/**
 * One site: finding it (geocoding, place search), its boundary and parcels,
 * vehicle detection, OSM details, NatCat data and the risk score.
 */
export function registerSiteHandlers(): void {
  handle(IPC.geocode, ({ query, name }) => geocode(query, name));
  handle(IPC.placesAutocomplete, ({ query, near }) =>
    placesAutocomplete(query, near),
  );
  handle(IPC.detectBoundary, ({ lat, lon, name, address, parameters }) =>
    detectBoundary(lat, lon, name, address, parameters),
  );
  handle(IPC.parcelsAround, ({ lat, lon }) => parcelsAround(lat, lon));
  handle(IPC.parcelsForAddress, ({ address, lat, lon, siteAddress }) =>
    parcelsForAddress(address, {
      lat,
      lon,
      ...(siteAddress ? { address: siteAddress } : {}),
    }),
  );
  handle(IPC.osmDetails, ({ lat, lon, name, address }) =>
    getOsmDetails(lat, lon, name, address),
  );
  handle(
    IPC.detectVehicles,
    ({ lat, lon, boundary, parameters, wayback, capture }) =>
      recountVehicles(lat, lon, boundary, parameters, wayback, capture),
  );
  handle(
    IPC.detectVehiclesSweep,
    ({ lat, lon, boundary, parameters, wayback, capture }) =>
      sweepVehiclesOnImage(lat, lon, boundary, parameters, wayback, capture),
  );
  handle(
    IPC.scoreRisk,
    ({
      lat,
      lon,
      assetValue,
      detection,
      boundary,
      parameters,
      natCat,
      hailZone,
      hailPostalCode,
      terms,
    }) =>
      scoreRisk(
        lat,
        lon,
        assetValue,
        detection,
        boundary,
        hailZone,
        parameters,
        natCat,
        hailPostalCode,
        terms,
      ),
  );
  handle(
    IPC.resolveNatCat,
    async ({ lat, lon }) => (await resolveNatCat(lat, lon)) ?? null,
  );
  handle(IPC.testNatCatConnector, ({ provider }) =>
    testNatCatConnector(provider),
  );
  handle(IPC.analyzeDealership, ({ dealership, parameters, sessionId }) =>
    analyzeDealership(dealership, parameters, undefined, sessionId),
  );
  handle(IPC.buildingOverlay, (request) => buildingOverlayAt(request));
}
