import { describe, expect, it, vi } from "vitest";
import {
  acceptableInGroup,
  aiRepairs,
  confirmsAddress,
  ruleRepair,
  type RowRepair,
} from "./rowRepair";

/** A fake geocoder that knows only the listed addresses. */
function geocoder(
  known: Record<string, string>,
): ReturnType<typeof vi.fn<(query: string) => Promise<string | null>>> {
  return vi.fn((query: string) => Promise.resolve(known[query] ?? null));
}

describe("rule repair", () => {
  it("suggests the first candidate the geocoder finds", async () => {
    const geocode = geocoder({
      "Daimlerstraße 12, 71034 Böblingen":
        "12, Daimlerstraße, 71034 Böblingen, Deutschland",
    });
    await expect(
      ruleRepair("Daimlerstr. 12-14, 71034 Böblingen", geocode),
    ).resolves.toEqual({
      from: "Daimlerstr. 12-14, 71034 Böblingen",
      to: "Daimlerstraße 12, 71034 Böblingen",
      label: "12, Daimlerstraße, 71034 Böblingen, Deutschland",
      source: "rules",
      fixes: ["abbreviation", "houseNumberRange"],
    });
    // The full range was tried first and not found.
    expect(geocode.mock.calls.map(([q]) => q)).toEqual([
      "Daimlerstraße 12-14, 71034 Böblingen",
      "Daimlerstraße 12, 71034 Böblingen",
    ]);
  });

  it("suggests nothing the geocoder does not confirm", async () => {
    await expect(
      ruleRepair("Hauptstr. 5, 70173 Stuttgart", geocoder({})),
    ).resolves.toBeNull();
    // Found, but under another postcode: not a confirmation.
    await expect(
      ruleRepair(
        "Hauptstr. 5, 70173 Stuttgart",
        geocoder({
          "Hauptstraße 5, 70173 Stuttgart":
            "5, Hauptstraße, 70771 Leinfelden-Echterdingen, Deutschland",
        }),
      ),
    ).resolves.toBeNull();
    // No rule applies: the geocoder is not asked at all.
    const geocode = geocoder({});
    await expect(
      ruleRepair("Hauptstraße 5, 70173 Stuttgart", geocode),
    ).resolves.toBeNull();
    expect(geocode).not.toHaveBeenCalled();
  });

  it("checks the postcode of a confirmation", () => {
    expect(confirmsAddress("Ring 2, 04109 Leipzig", null)).toBe(false);
    expect(
      confirmsAddress("Ring 2, 04109 Leipzig", "2, Ring, 04109 Leipzig"),
    ).toBe(true);
  });
});

describe("AI repair", () => {
  it("keeps only suggestions the geocoder confirms", async () => {
    const ask = vi.fn(() =>
      Promise.resolve([
        { id: "a", address: "Industriegebiet West 3, 38518 Gifhorn" },
        { id: "b", address: "Nowhere 1, 38518 Gifhorn" },
        { id: "zz", address: "Unknown row" },
      ]),
    );
    const result = await aiRepairs(
      [
        { id: "a", address: "Ind West 3, 38518 Gifhorn" },
        { id: "b", address: "Nowhre 1, 38518 Gifhorn" },
      ],
      ask,
      geocoder({
        "Industriegebiet West 3, 38518 Gifhorn":
          "3, Industriegebiet West, 38518 Gifhorn, Deutschland",
      }),
    );
    expect(result).toEqual({
      a: {
        from: "Ind West 3, 38518 Gifhorn",
        to: "Industriegebiet West 3, 38518 Gifhorn",
        label: "3, Industriegebiet West, 38518 Gifhorn, Deutschland",
        source: "ai",
        fixes: [],
      },
    });
  });

  it("does not ask without rows", async () => {
    const ask = vi.fn(() => Promise.resolve([]));
    await expect(aiRepairs([], ask, geocoder({}))).resolves.toEqual({});
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("group acceptance", () => {
  const repair: RowRepair = {
    from: "Daimlerstr.12, 71034 Böblingen",
    to: "Daimlerstraße 12, 71034 Böblingen",
    label: "12, Daimlerstraße, 71034 Böblingen, Deutschland",
    source: "rules",
    fixes: ["abbreviation"],
  };

  it("takes spelling fixes found to the house under the same postcode", () => {
    expect(acceptableInGroup(repair)).toBe(true);
  });

  it.each<[string, Partial<RowRepair>]>([
    ["a model's suggestion", { source: "ai", fixes: [] }],
    ["a range cut to one number", { fixes: ["houseNumberRange"] }],
    ["a hit on the street", { label: "Daimlerstraße, 71034 Böblingen" }],
    ["a hit without a postcode", { label: "12, Daimlerstraße, Böblingen" }],
    ["another postcode", { label: "12, Daimlerstraße, 71032 Böblingen" }],
    [
      "an address without a postcode",
      { from: "Daimlerstr. 12, Böblingen", to: "Daimlerstraße 12, Böblingen" },
    ],
  ])("leaves %s to a single decision", (_what, patch) => {
    expect(acceptableInGroup({ ...repair, ...patch })).toBe(false);
  });
});
