import { describe, expect, it } from "vitest";
import { attributionHtml, esriCreditHtml } from "./attributionHtml";

describe("attributionHtml", () => {
  it("links the name instead of showing the raw address", () => {
    expect(
      attributionHtml(
        "© OpenStreetMap contributors, https://openstreetmap.org/copyright",
      ),
    ).toBe(
      '<a href="https://openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>',
    );
  });

  it("keeps a line without an address as escaped text", () => {
    expect(attributionHtml("© A & B")).toBe("© A &amp; B");
  });

  it("falls back to the host name when the line is only an address", () => {
    expect(attributionHtml("https://example.org/terms")).toBe(
      '<a href="https://example.org/terms" target="_blank" rel="noreferrer">example.org</a>',
    );
  });
});

describe("esriCreditHtml", () => {
  it("puts one copyright sign in front", () => {
    expect(esriCreditHtml("© Esri, Maxar")).toBe("&copy; Esri, Maxar");
    expect(esriCreditHtml("Esri, Maxar")).toBe("&copy; Esri, Maxar");
  });

  it("shows markup from a portfolio file as text", () => {
    const html = esriCreditHtml(
      '© <meta http-equiv="refresh" content="0;url=https://evil.example">',
    );
    expect(html).not.toContain("<");
  });
});
