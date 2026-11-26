import { describe, expect, it } from "vitest";
import { attributionHtml } from "./attributionHtml";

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
