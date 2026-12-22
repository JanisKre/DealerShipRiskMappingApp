import { describe, expect, it } from "vitest";
import {
  agentGatewayBlock,
  aiAllowedAtAll,
  aiEndpointAllowed,
  hostMatches,
  parsePolicy,
  policyFilePath,
} from "./policy";

describe("policyFilePath", () => {
  it("uses the machine-wide location of each platform", () => {
    expect(policyFilePath("darwin")).toBe(
      "/Library/Application Support/Dealership Risk Mapping/policy.json",
    );
    expect(policyFilePath("win32", { ProgramData: "D:\\ProgramData\\" })).toBe(
      "D:\\ProgramData\\Dealership Risk Mapping\\policy.json",
    );
    expect(policyFilePath("win32", {})).toBe(
      "C:\\ProgramData\\Dealership Risk Mapping\\policy.json",
    );
    expect(policyFilePath("linux")).toBe(
      "/etc/dealership-risk-mapping/policy.json",
    );
  });
});

describe("parsePolicy", () => {
  it("accepts a complete policy and normalises URLs and hosts", () => {
    const parsed = parsePolicy(
      JSON.stringify({
        version: 1,
        updateChecks: false,
        ai: {
          mode: "allowed-hosts",
          allowedHosts: ["AI.Example.com", "*.corp.example"],
        },
        agentGateway: false,
        environmentKeys: false,
        geocoding: {
          nominatimUrl: "https://nominatim.corp.example/search",
          photonUrl: "http://localhost:2322/api",
          cacheDays: 7,
        },
        openMeteo: "commercial-only",
        allowedHosts: ["tiles.corp.example"],
        proxy: { authServerAllowlist: "*.corp.example" },
      }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.policy.ai?.allowedHosts).toEqual([
      "ai.example.com",
      "*.corp.example",
    ]);
    expect(parsed.policy.geocoding?.photonUrl).toBe(
      "http://localhost:2322/api",
    );
  });

  it("accepts the proxy prompt switch and screening caps", () => {
    const parsed = parsePolicy(
      '{"proxy":{"prompt":false},"screeningRun":{"maxAiCalls":20,"maxImages":10,"maxConsecutiveFailures":2}}',
    );
    expect(parsed).toEqual({
      ok: true,
      policy: {
        proxy: { prompt: false },
        screeningRun: {
          maxAiCalls: 20,
          maxImages: 10,
          maxConsecutiveFailures: 2,
        },
      },
    });
  });

  it("accepts an empty policy", () => {
    expect(parsePolicy("{}")).toEqual({ ok: true, policy: {} });
  });

  it.each([
    ["not JSON", "{", "not valid JSON"],
    ["an unknown key (typo)", '{"updateCheck": false}', "(root)"],
    [
      "plain HTTP to a remote geocoder",
      '{"geocoding":{"nominatimUrl":"http://nominatim.corp/search"}}',
      "geocoding.nominatimUrl",
    ],
    [
      "credentials in a geocoder URL",
      '{"geocoding":{"photonUrl":"https://u:p@photon.corp/api"}}',
      "geocoding.photonUrl",
    ],
    ["an unknown AI mode", '{"ai":{"mode":"cloud"}}', "ai.mode"],
    [
      "a URL instead of a host",
      '{"ai":{"mode":"allowed-hosts","allowedHosts":["https://ai.corp"]}}',
      "ai.allowedHosts.0",
    ],
    [
      "a retention above 30 days",
      '{"geocoding":{"cacheDays":90}}',
      "geocoding.cacheDays",
    ],
    [
      "a switch value with spaces",
      '{"proxy":{"authServerAllowlist":"a b"}}',
      "proxy.authServerAllowlist",
    ],
    [
      "a prompt switch that is no boolean",
      '{"proxy":{"prompt":"no"}}',
      "proxy.prompt",
    ],
    [
      "a screening cap of zero",
      '{"screeningRun":{"maxAiCalls":0}}',
      "screeningRun.maxAiCalls",
    ],
    [
      "a screening cap that is no whole number",
      '{"screeningRun":{"maxImages":2.5}}',
      "screeningRun.maxImages",
    ],
    [
      "an unknown screening key",
      '{"screeningRun":{"maxTokens":10}}',
      "screeningRun",
    ],
  ])("rejects %s as a whole", (_label, text, path) => {
    const parsed = parsePolicy(text);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.problem).toContain(path);
  });
});

describe("AI gate", () => {
  it("allows everything without an ai key", () => {
    expect(aiEndpointAllowed({}, "https://api.openai.com/v1")).toBe(true);
    expect(aiAllowedAtAll({})).toBe(true);
  });

  it("blocks every endpoint when off, the local runtime included", () => {
    const policy = { ai: { mode: "off" as const } };
    expect(aiEndpointAllowed(policy, "http://localhost:11434/v1")).toBe(false);
    expect(aiEndpointAllowed(policy, "https://api.openai.com/v1")).toBe(false);
    expect(aiAllowedAtAll(policy)).toBe(false);
  });

  it("allows only this computer in local-only mode", () => {
    const policy = { ai: { mode: "local-only" as const } };
    expect(aiEndpointAllowed(policy, "http://127.0.0.1:1234/v1")).toBe(true);
    expect(aiEndpointAllowed(policy, "http://[::1]:8080/v1")).toBe(true);
    expect(aiEndpointAllowed(policy, "https://api.anthropic.com")).toBe(false);
  });

  it("allows listed hosts and this computer in allowed-hosts mode", () => {
    const policy = {
      ai: {
        mode: "allowed-hosts" as const,
        allowedHosts: ["ai.corp.example", "*.azure.example"],
      },
    };
    expect(aiEndpointAllowed(policy, "https://ai.corp.example/v1")).toBe(true);
    expect(aiEndpointAllowed(policy, "https://eu.azure.example/v1")).toBe(true);
    expect(aiEndpointAllowed(policy, "https://azure.example/v1")).toBe(false);
    expect(aiEndpointAllowed(policy, "https://evil-ai.corp.example/v1")).toBe(
      false,
    );
    expect(aiEndpointAllowed(policy, "http://localhost:11434")).toBe(true);
    expect(aiEndpointAllowed(policy, "not a url")).toBe(false);
  });
});

describe("agent gateway gate", () => {
  it("says why the policy keeps the gateway off", () => {
    expect(agentGatewayBlock({})).toBeNull();
    expect(agentGatewayBlock({ agentGateway: false })).toBe("forbidden");
    expect(agentGatewayBlock({ ai: { mode: "off" } })).toBe("aiOff");
    expect(
      agentGatewayBlock({ ai: { mode: "off" }, agentGateway: false }),
    ).toBe("forbidden");
    expect(
      agentGatewayBlock({ ai: { mode: "off" }, agentGateway: true }),
    ).toBeNull();
    expect(agentGatewayBlock({ ai: { mode: "local-only" } })).toBeNull();
  });
});

describe("hostMatches", () => {
  it("matches exact names and wildcard subdomains only", () => {
    expect(hostMatches("A.Example.com", ["a.example.com"])).toBe(true);
    expect(hostMatches("x.a.example.com", ["*.example.com"])).toBe(true);
    expect(hostMatches("example.com", ["*.example.com"])).toBe(false);
    expect(hostMatches("badexample.com", ["*.example.com"])).toBe(false);
  });
});
