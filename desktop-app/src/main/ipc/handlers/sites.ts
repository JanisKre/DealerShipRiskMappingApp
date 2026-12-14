import { IPC } from "@shared/ipc-channels";
import {
  analyzeDealership,
  recountVehicles,
  sweepVehiclesOnImage,
} from "../../services/analyze.service";
import { detectBoundary } from "../../services/boundary.service";
import { buildingOverlayAt } from "../../services/detection/roof-mask.service";
import { geocode } from "../../services/geocoding.service";
import {
  resolveNatCat,
  testNatCatConnector,
} from "../../services/natcat.service";
import { getOsmDetails } from "../../services/osmDetails.service";
import {
  parcelsAround,
  parcelsForAddress,
} from "../../services/parcel-picker.service";
import { placesAutocomplete } from "../../services/places.service";
import { scoreRisk } from "../../services/risk.service";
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
  handle(IPC.detectVehicles, ({ lat, lon, boundary, parameters, wayback }) =>
    recountVehicles(lat, lon, boundary, parameters, wayback),
  );
  handle(
    IPC.detectVehiclesSweep,
    ({ lat, lon, boundary, parameters, wayback }) =>
      sweepVehiclesOnImage(lat, lon, boundary, parameters, wayback),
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
      ),
  );
  handle(
    IPC.resolveNatCat,
    async ({ lat, lon }) => (await resolveNatCat(lat, lon)) ?? null,
  );
  handle(IPC.testNatCatConnector, ({ provider }) =>
    testNatCatConnector(provider),
  );
  handle(IPC.analyzeDealership, ({ dealership, parameters }) =>
    analyzeDealership(dealership, parameters),
  );
  handle(IPC.buildingOverlay, (request) => buildingOverlayAt(request));
}
