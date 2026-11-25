import { describe, expect, it } from "vitest";
import { DOCS_URL, docsUrl } from "./constants";

describe("docsUrl", () => {
  it("links a page in the app's language", () => {
    expect(docsUrl("imagery", "de")).toBe(`${DOCS_URL}imagery/?lang=de`);
  });

  it("keeps the anchor after the language", () => {
    expect(docsUrl("settings#ai-assistant", "fr")).toBe(
      `${DOCS_URL}settings/?lang=fr#ai-assistant`,
    );
  });

  it("reduces a regional tag and leaves out unknown languages", () => {
    expect(docsUrl("glossary", "en-GB")).toBe(`${DOCS_URL}glossary/?lang=en`);
    expect(docsUrl("glossary", "it")).toBe(`${DOCS_URL}glossary/`);
  });
});
