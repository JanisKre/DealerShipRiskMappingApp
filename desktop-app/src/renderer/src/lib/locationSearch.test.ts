import { describe, expect, it } from "vitest";
import {
  matchLocation,
  matchSnippet,
  matchesLocation,
  searchLocations,
} from "./locationSearch";

const site = {
  name: "Autohaus Müller GmbH",
  address: "Augsburger Straße 12, 89312 Günzburg",
};

describe("matchesLocation", () => {
  it("finds the town and street in the address", () => {
    expect(matchesLocation(site, "Günzburg")).toBe(true);
    expect(matchesLocation(site, "augsburger strasse")).toBe(true);
    expect(matchesLocation(site, "Augsburger Str. 12")).toBe(true);
    expect(matchesLocation(site, "89312")).toBe(true);
  });

  it("takes every way of typing an umlaut", () => {
    for (const query of ["Müller", "mueller", "MULLER", "gunzburg"]) {
      expect(matchesLocation(site, query)).toBe(true);
    }
  });

  it("needs every word, in any order and across name and address", () => {
    expect(matchesLocation(site, "Müller Günzburg")).toBe(true);
    expect(matchesLocation(site, "günzburg autohaus")).toBe(true);
    expect(matchesLocation(site, "müller berlin")).toBe(false);
  });

  it("forgives a slip in longer words of name and address", () => {
    expect(matchesLocation(site, "Autohuas")).toBe(true);
    expect(matchesLocation(site, "Gunzbrug")).toBe(true);
    // Words under five letters are taken as typed.
    expect(matchesLocation(site, "Muhl")).toBe(false);
  });

  it("does not match figures that aren't written in the location", () => {
    expect(matchesLocation(site, "2896")).toBe(false);
    expect(matchesLocation({ name: "X" }, "6")).toBe(false);
  });

  it("finds group, sales partner, sub-portfolio and notes", () => {
    const booked = {
      ...site,
      group: "Emil Frey",
      salesPartner: "Makler Schulz",
      subPortfolio: "Süd",
      notes: "Dach nach Hagel 2023 erneuert, Carports fehlen.",
    };
    expect(matchLocation(booked, "Frey")?.field).toBe("group");
    expect(matchLocation(booked, "Schulz")?.field).toBe("salesPartner");
    expect(matchLocation(booked, "sud")?.field).toBe("subPortfolio");
    expect(matchLocation(booked, "Carports")?.field).toBe("notes");
    expect(matchLocation(booked, "Müller")?.field).toBe("name");
    expect(matchLocation(booked, "Müller Günzburg")?.field).toBe("address");
  });

  it("matches everything for an empty query", () => {
    expect(matchesLocation({ name: "X" }, "  ")).toBe(true);
  });
});

describe("searchLocations", () => {
  const list = [
    { name: "Auto Schmidt", address: "Müllerweg 3, Dresden" },
    { name: "Müller Automobile", address: "Hauptstraße 1, Leipzig" },
    {
      name: "Autohaus Lang",
      address: "Ring 2",
      notes: "Ansprechpartner Müller",
    },
    { name: "Autohaus Müller", address: "Ring 9, Chemnitz" },
  ];

  it("puts name matches first, then address, then notes", () => {
    expect(searchLocations(list, "Müller").map((d) => d.name)).toEqual([
      "Müller Automobile",
      "Autohaus Müller",
      "Auto Schmidt",
      "Autohaus Lang",
    ]);
  });

  it("puts the name the query starts first", () => {
    expect(searchLocations(list, "Autohaus M")[0].name).toBe("Autohaus Müller");
  });

  it("keeps the given order without a query", () => {
    expect(searchLocations(list, "")).toEqual(list);
  });
});

describe("matchSnippet", () => {
  it("cuts the note from the word found", () => {
    const notes =
      "Besichtigung im Frühjahr, Zufahrt über den Hof. Dach nach Hagel 2023 erneuert, Carports über dem Neuwagenlager fehlen noch.";
    const snippet = matchSnippet(notes, "carports");
    expect(snippet.startsWith("…Carports über dem")).toBe(true);
    expect(snippet.length).toBeLessThanOrEqual(72);
  });

  it("keeps a short note whole", () => {
    expect(matchSnippet("Neubau 2024", "neubau")).toBe("Neubau 2024");
  });
});
