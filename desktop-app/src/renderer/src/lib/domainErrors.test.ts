import { afterAll, describe, expect, it } from "vitest";
import i18n from "@renderer/i18n";
import {
  DOMAIN_ERROR_CODES,
  DomainError,
  HTTP_FAILED,
  HTTP_TIMED_OUT,
  isAddressNotFound,
  parseDomainError,
  type DomainErrorCode,
} from "@shared/domain-errors";
import { errorReason } from "./notify";
import { unlocatedReason } from "./unlocatedReason";

const ipc = (message: string): Error =>
  new Error(
    `Error invoking remote method 'dealership:analyze': Error: ${message}`,
  );

const PARAMS: Partial<Record<DomainErrorCode, Record<string, string>>> = {
  GEOCODE_NOT_FOUND: { address: 'Weg "A} 1": 2, Ort' },
  ADDRESS_PO_BOX: { address: "Postfach 12, 01219 Dresden" },
  NO_LOCATION: { name: "Autohaus Test" },
  DETECTOR_EXITED: { model: "dealer 1.0" },
  DETECTOR_TIMEOUT: { model: "dealer 1.0" },
  DETECTOR_LOAD_FAILED: { model: "dealer 1.0" },
  SERVICE_FAILED: { status: "503" },
};

describe("domain errors (DEV-8)", () => {
  const before = i18n.language;
  afterAll(async () => {
    await i18n.changeLanguage(before);
  });

  it.each(["de", "en", "fr"])("have a text for every code in %s", async (l) => {
    await i18n.changeLanguage(l);
    const texts = DOMAIN_ERROR_CODES.map((code) => {
      const key = `common.domainErrors.${code}`;
      expect(i18n.exists(key, { lng: l, fallbackLng: [] }), key).toBe(true);
      const params = PARAMS[code] ?? {};
      const text = errorReason(
        ipc(new DomainError(code, "English sentence", params).message),
      );
      expect(text).not.toMatch(/English sentence|\{\{|[A-Z]+_[A-Z]+/);
      for (const value of Object.values(params)) expect(text).toContain(value);
      return text;
    });
    expect(new Set(texts).size).toBe(DOMAIN_ERROR_CODES.length);
  });

  it("recognises what older portfolios stored", () => {
    const legacy: Array<[string, DomainErrorCode, Record<string, string>]> = [
      [
        "Address could not be resolved: Marienplatz 1",
        "GEOCODE_NOT_FOUND",
        { address: "Marienplatz 1" },
      ],
      [
        "Address is a post-office box and names no site: Postfach 1",
        "ADDRESS_PO_BOX",
        { address: "Postfach 1" },
      ],
      [
        "No location for 'Haus O'Neil' (neither coordinates nor address)",
        "NO_LOCATION",
        { name: "Haus O'Neil" },
      ],
      [
        "Vehicle count failed (model dealer 1.0): the inference process ended (exit code 1)",
        "DETECTOR_EXITED",
        { model: "dealer 1.0" },
      ],
      [
        "Vehicle count failed (model dealer 1.0): the model did not load within 120 s",
        "DETECTOR_TIMEOUT",
        { model: "dealer 1.0" },
      ],
      [
        "The portfolio must be saved before its images are scanned.",
        "PORTFOLIO_NOT_SAVED",
        {},
      ],
      [HTTP_TIMED_OUT, "SERVICE_TIMEOUT", {}],
      [HTTP_FAILED, "SERVICE_UNREACHABLE", {}],
      [`${HTTP_FAILED} (503)`, "SERVICE_FAILED", { status: "503" }],
    ];
    for (const [message, code, params] of legacy)
      expect(parseDomainError(ipc(message).message)).toEqual({ code, params });
  });

  it("leaves any other text alone", () => {
    expect(parseDomainError("disk full")).toBeNull();
    expect(errorReason(ipc("disk full"))).toBe("disk full");
    expect(parseDomainError(`OpenAI: ${HTTP_FAILED} (401): no key`)).toBeNull();
  });

  it("stays readable when the store cuts a long message", () => {
    const message = new DomainError(
      "GEOCODE_NOT_FOUND",
      `Address could not be resolved: ${"x".repeat(2_000)}`,
      { address: "x".repeat(2_000) },
    ).message.slice(0, 500);
    expect(isAddressNotFound(message)).toBe(true);
    expect(parseDomainError(message)?.params.address).toHaveLength(200);
  });

  it("words the reason of a row in the location list", async () => {
    await i18n.changeLanguage("de");
    const row = (message: string): string => unlocatedReason(message, i18n.t);
    expect(row("Address could not be resolved: X")).toBe(
      "Adresse nicht gefunden",
    );
    expect(
      row(new DomainError("GEOCODE_NOT_FOUND", "s", { address: "X" }).message),
    ).toBe("Adresse nicht gefunden");
    expect(row(new DomainError("DETECTOR_MISSING", "s").message)).toBe(
      "Dafür wird ein Modell zur Fahrzeugerkennung benötigt",
    );
    expect(row("socket hang up")).toBe("Analyse fehlgeschlagen");
  });
});
