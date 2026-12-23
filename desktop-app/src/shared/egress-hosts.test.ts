import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  configuredEgressHosts,
  isBuiltInEgressUrl,
  isEgressAllowed,
  mayFollowRedirect,
} from "./egress-hosts";

describe("isBuiltInEgressUrl", () => {
  it("accepts the app's own services over HTTPS", () => {
    expect(
      isBuiltInEgressUrl("https://nominatim.openstreetmap.org/search?q=a"),
    ).toBe(true);
    expect(isBuiltInEgressUrl("https://GDI.Berlin.de/services/wfs")).toBe(true);
    expect(
      isBuiltInEgressUrl("https://wayback.maptiles.arcgis.com/arcgis/rest"),
    ).toBe(true);
  });

  it("refuses plain HTTP, another port and look-alike hosts", () => {
    expect(isBuiltInEgressUrl("http://github.com/")).toBe(false);
    expect(isBuiltInEgressUrl("https://github.com:8443/")).toBe(false);
    expect(isBuiltInEgressUrl("https://github.com.evil.example/")).toBe(false);
    expect(isBuiltInEgressUrl("https://evil.github.com/")).toBe(false);
    expect(isBuiltInEgressUrl("https://notgithub.com/")).toBe(false);
    expect(isBuiltInEgressUrl("https://github.com@evil.example/")).toBe(false);
    expect(isBuiltInEgressUrl("file:///etc/passwd")).toBe(false);
    expect(isBuiltInEgressUrl("not a url")).toBe(false);
  });

  it("accepts subdomains only of the tile servers that use them", () => {
    expect(isBuiltInEgressUrl("https://a.tile.openstreetmap.org/")).toBe(true);
    expect(isBuiltInEgressUrl("https://tile.openstreetmap.org/")).toBe(true);
    expect(isBuiltInEgressUrl("https://eviltile.openstreetmap.org/")).toBe(
      false,
    );
  });

  it("accepts the shared S3 endpoint for the Wayback configuration only", () => {
    expect(
      isBuiltInEgressUrl(
        "https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json",
      ),
    ).toBe(true);
    expect(
      isBuiltInEgressUrl("https://s3-us-west-2.amazonaws.com/other-bucket/x"),
    ).toBe(false);
    expect(
      isBuiltInEgressUrl(
        "https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com.evil/x",
      ),
    ).toBe(false);
  });
});

describe("mayFollowRedirect", () => {
  it("holds for the public services, whose files move to a storage host", () => {
    for (const url of [
      "https://github.com/JanisKre/x/releases/download/v1/file",
      "https://huggingface.co/x/resolve/main/model.onnx",
      "https://nominatim.openstreetmap.org/search",
      "https://gdi.berlin.de/services/wfs",
    ])
      expect(mayFollowRedirect(url), url).toBe(true);
  });

  it("does not hold for AI providers, this computer and configured hosts", () => {
    for (const url of [
      "https://api.openai.com/v1/chat/completions",
      "https://API.Anthropic.com/v1/messages",
      "https://generativelanguage.googleapis.com/v1beta",
      "https://api.typesafe.ai/",
      "http://127.0.0.1:11434/api/chat",
      "https://ai.corp.example/v1",
      "not a url",
    ])
      expect(mayFollowRedirect(url), url).toBe(false);
  });
});

describe("configuredEgressHosts", () => {
  const settings = {
    language: "de",
    llm: { provider: "custom", baseUrl: "https://ai.corp.example/v1" },
    natCat: {
      connectors: {
        "swissre-catnet": { endpoint: "https://hazard.corp.example/api" },
      },
    },
    mcpServers: [
      { id: "a", name: "Docs", url: "https://mcp.corp.example/mcp" },
    ],
    wmsTileUrl: "https://tiles.corp.example/wmts/{z}/{x}/{y}.png",
    overpassUrl: "http://localhost:12345/api/interpreter",
    customImagery: { note: "see https://not-a-setting.example in the text" },
  };
  const policy = {
    geocoding: { nominatimUrl: "https://nominatim.corp.example/search" },
  };

  it("collects the host of every saved address, however deeply nested", () => {
    expect(configuredEgressHosts(settings, policy).sort()).toEqual([
      "ai.corp.example",
      "hazard.corp.example",
      "localhost",
      "mcp.corp.example",
      "nominatim.corp.example",
      "tiles.corp.example",
    ]);
  });

  it("ignores text that merely mentions an address", () => {
    expect(configuredEgressHosts(settings, policy)).not.toContain(
      "not-a-setting.example",
    );
  });

  it("adds the policy's window hosts and survives odd input", () => {
    expect(configuredEgressHosts(null, undefined, ["*.Corp.Example"])).toEqual([
      "*.corp.example",
    ]);
  });
});

describe("isEgressAllowed", () => {
  it("allows this computer, also over plain HTTP", () => {
    expect(isEgressAllowed("http://localhost:11434/api/tags")).toBe(true);
    expect(isEgressAllowed("http://127.0.0.1:1234/v1/models")).toBe(true);
    expect(isEgressAllowed("http://[::1]:8080/v1")).toBe(true);
  });

  it("allows a configured host, exact or by pattern, over HTTPS only", () => {
    const configured = ["ai.corp.example", "*.tiles.example"];
    expect(isEgressAllowed("https://ai.corp.example/v1/chat", configured)).toBe(
      true,
    );
    expect(isEgressAllowed("https://a.tiles.example/1/2/3", configured)).toBe(
      true,
    );
    expect(isEgressAllowed("http://ai.corp.example/v1/chat", configured)).toBe(
      false,
    );
    expect(isEgressAllowed("https://other.example/", configured)).toBe(false);
  });

  it("refuses everything else", () => {
    expect(isEgressAllowed("https://evil.example/collect?d=secret")).toBe(
      false,
    );
    expect(isEgressAllowed("http://192.168.1.10/")).toBe(false);
    expect(isEgressAllowed("http://169.254.169.254/latest/meta-data")).toBe(
      false,
    );
    expect(isEgressAllowed("ftp://github.com/")).toBe(false);
    expect(isEgressAllowed("")).toBe(false);
  });
});

/**
 * Addresses that appear in the code but are never requested by the main
 * process: XML namespaces, identifiers, links shown to the user, examples.
 */
const NOT_REQUESTED = new Set([
  "www.w3.org",
  "www.opengis.net",
  "inspire.ec.europa.eu",
  "www.adv-online.de",
  "schemas.openxmlformats.org",
  // A WFS stored-query identifier, sent as a parameter.
  "repository.gdi-de.org",
  // A2UI catalog identifiers.
  "a2ui.org",
  "dealership-risk-mapping.app",
  // Links opened in the browser.
  "janiskre.github.io",
  "docs.overturemaps.org",
  "www.munichre.com",
  // Named as the destination of Ollama cloud models; Ollama sends there.
  "ollama.com",
  // Examples in comments.
  "nominatim.corp",
  "photon.corp",
]);

describe("the built-in list covers the code", () => {
  const root = resolve(__dirname, "..");
  const files = ["main", "shared"].flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".ts") && !/\.test\.ts$/.test(f))
      .map((f) => join(root, dir, f)),
  );

  it("names no host that is neither listed nor marked as not requested", () => {
    const unknown = new Set<string>();
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      // The host and the rest of the address up to the closing quote.
      for (const [, name, rest] of text.matchAll(
        /https?:\/\/([A-Za-z0-9.-]+)([^\s"'`]*)/g,
      )) {
        // A template (`https://${host}`) leaves nothing; a fragment such as
        // "customer-" from a comment has no dot.
        const host = name.toLowerCase().replace(/\.$/, "");
        if (!host.includes(".") && host !== "localhost") continue;
        if (NOT_REQUESTED.has(host)) continue;
        if (isEgressAllowed(`https://${host}/`)) continue;
        // The shared S3 endpoint is listed with its folder.
        if (isEgressAllowed(`https://${host}${rest}`)) continue;
        unknown.add(`${host} (${file.slice(root.length + 1)})`);
      }
    }
    expect([...unknown]).toEqual([]);
  });
});
