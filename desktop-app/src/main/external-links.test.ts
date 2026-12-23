import { describe, expect, it } from "vitest";
import { docsUrl } from "@shared/constants";
import { externalUrl } from "./external-links";

describe("externalUrl", () => {
  it("opens the documentation links of the settings", () => {
    const url = docsUrl("settings#mcp", "de");
    expect(externalUrl(url)).toBe(url);
  });

  it("passes https and mailto links", () => {
    expect(
      externalUrl(
        "https://github.com/JanisKre/DealerShipRiskMappingApp/tree/main/datasets#files",
      ),
    ).toBe(
      "https://github.com/JanisKre/DealerShipRiskMappingApp/tree/main/datasets#files",
    );
    expect(externalUrl("mailto:info@example.org")).toBe(
      "mailto:info@example.org",
    );
  });

  it("opens a plain http address as https", () => {
    expect(externalUrl("http://www.autohaus-beispiel.de/kontakt")).toBe(
      "https://www.autohaus-beispiel.de/kontakt",
    );
    expect(externalUrl("http://example.org:80/a")).toBe(
      "https://example.org/a",
    );
  });

  it("keeps address, subject and text of a mail link and nothing else", () => {
    expect(
      externalUrl(
        "mailto:info@example.org?subject=Ihre%20Anfrage&attach=/etc/hosts&bcc=x@example.com&Body=a%20b+c#x",
      ),
    ).toBe("mailto:info@example.org?subject=Ihre%20Anfrage&Body=a%20b+c");
    expect(externalUrl("mailto:info@example.org?cc=x@example.com")).toBe(
      "mailto:info@example.org",
    );
  });

  it("refuses every other scheme, credentials and broken addresses", () => {
    for (const url of [
      "file:///etc/passwd",
      "tel:+49301234567",
      "javascript:alert(1)",
      "ftp://example.org/x",
      "smb://server/share",
      "https://user:pw@example.org/",
      "not a url",
    ])
      expect(externalUrl(url), url).toBeNull();
  });
});
