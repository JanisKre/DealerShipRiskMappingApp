import { describe, expect, it } from "vitest";
import { statesForPoint } from "../geodata/alkis-endpoints";
import { isInBavariaBox } from "../geodata/bavaria-lod2.service";
import {
  COUNTRY_PROFILES,
  countryProfileAt,
  GERMANY,
  noParcelSource,
  profileCovers,
} from "./profiles";

describe("country profiles", () => {
  it("picks Germany inside its box and nothing outside every box", () => {
    expect(countryProfileAt(51.05, 13.74)?.code).toBe("DE"); // Dresden
    expect(countryProfileAt(48.21, 16.37)).toBeNull(); // Vienna
    expect(countryProfileAt(40.42, -3.7)).toBeNull(); // Madrid
  });

  it("has unique codes and at least one parcel provider per profile", () => {
    const codes = COUNTRY_PROFILES.map((profile) => profile.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const profile of COUNTRY_PROFILES) {
      expect(profile.parcelProviders.length).toBeGreaterThan(0);
    }
  });

  it("asks the state cadastre first and Bayern's parcel map second", () => {
    expect(GERMANY.parcelProviders.map((provider) => provider.id)).toEqual([
      "de-alkis",
      "de-by-parcel-map",
    ]);
  });

  // The boundary asks no provider outside the profile's box, so every
  // point a German source covers must lie inside it; otherwise moving the
  // sources behind the profile would have dropped parcels at the border.
  it("holds every point a German parcel source covers", () => {
    let covered = 0;
    for (let lat = 46.5; lat <= 55.8; lat += 0.01) {
      for (let lon = 5; lon <= 15.8; lon += 0.01) {
        if (statesForPoint(lat, lon).length === 0 && !isInBavariaBox(lat, lon))
          continue;
        covered += 1;
        if (!profileCovers(GERMANY, lat, lon)) {
          throw new Error(`source covers ${lat},${lon} outside the DE box`);
        }
      }
    }
    expect(covered).toBeGreaterThan(100_000);
  });

  it("names the regions at a point, smallest first", () => {
    expect(GERMANY.regionsAt(53.55, 10.0)[0]).toBe("Hamburg");
    expect(GERMANY.regionsAt(48.21, 16.37)).toEqual([]);
  });

  it("reads German postcodes and leaves foreign addresses alone", () => {
    expect(GERMANY.postalCode("Gewerbepark 12345 Ost, 80331 München")).toBe(
      "80331",
    );
    expect(GERMANY.postalCode("D-01067 Dresden")).toBe("01067");
    expect(GERMANY.postalCode("12 Rue de Rivoli, 75001 Paris, France")).toBe(
      null,
    );
    expect(GERMANY.namesOtherCountry("Via Roma 1, 00184 Roma, Italia")).toBe(
      true,
    );
    expect(GERMANY.namesOtherCountry("Hauptstr. 1, 70173 Stuttgart")).toBe(
      false,
    );
  });

  it("answers a point without a profile like the cadastre outside every state", () => {
    const lookup = noParcelSource();
    expect(lookup).toEqual({
      parcels: [],
      state: null,
      truncated: false,
      reachable: false,
      containsAnchor: false,
      status: "unsupportedHere",
    });
    // A fresh list each time: the cascade may hold on to it.
    expect(noParcelSource().parcels).not.toBe(lookup.parcels);
  });
});
