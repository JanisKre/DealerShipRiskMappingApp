import { afterEach, describe, expect, it, vi } from "vitest";
import { AI_BLOCKED_BY_POLICY } from "@shared/policy";
import {
  agentGatewayAllowed,
  applyProxyPolicy,
  assertAiEndpointAllowed,
  environmentKeysAllowed,
  getPolicyStatus,
  loadPolicy,
  nominatimSearchUrl,
  openMeteoPolicy,
  setPolicyForTests,
  untrustedOwnership,
  updateChecksPolicy,
  type PolicyFileOwner,
} from "./policy.service";

const ROOT_OWNED = (): PolicyFileOwner => ({ uid: 0, mode: 0o100644 });

function enoent(): never {
  throw Object.assign(new Error("missing"), { code: "ENOENT" });
}

afterEach(() => {
  setPolicyForTests(null);
  vi.restoreAllMocks();
});

describe("loadPolicy", () => {
  it("treats a missing file as no policy (current behaviour)", () => {
    const status = loadPolicy("/nowhere/policy.json", enoent);
    expect(status).toEqual({
      state: "none",
      path: "/nowhere/policy.json",
      policy: {},
    });
    expect(updateChecksPolicy()).toBeUndefined();
    expect(agentGatewayAllowed()).toBe(true);
    expect(environmentKeysAllowed()).toBe(true);
    expect(openMeteoPolicy()).toBe("allowed");
  });

  it("ignores an invalid file as a whole and logs why", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const status = loadPolicy(
      "/etc/x/policy.json",
      () => '{"updateChecks": false, "agentGatway": false}',
      ROOT_OWNED,
    );
    expect(status.state).toBe("invalid");
    expect(status.policy).toEqual({});
    expect(status.problem).toBeTruthy();
    // The valid key next to the typo is not applied either.
    expect(updateChecksPolicy()).toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it("ignores an unreadable file", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const status = loadPolicy("/etc/x/policy.json", () => {
      throw Object.assign(new Error("denied"), { code: "EACCES" });
    });
    expect(status).toMatchObject({
      state: "invalid",
      problem: "unreadable (EACCES)",
    });
  });

  it("applies a valid file, with a byte order mark from Notepad", () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const status = loadPolicy(
      "C:\\ProgramData\\x\\policy.json",
      () =>
        '\uFEFF{"updateChecks": false, "agentGateway": false, "environmentKeys": false, "openMeteo": "off"}',
      ROOT_OWNED,
    );
    expect(status.state).toBe("active");
    expect(getPolicyStatus()).toBe(status);
    expect(updateChecksPolicy()).toBe(false);
    expect(agentGatewayAllowed()).toBe(false);
    expect(environmentKeysAllowed()).toBe(false);
    expect(openMeteoPolicy()).toBe("off");
  });
});

describe("file ownership (macOS, Linux)", () => {
  it("trusts only a root-owned file that only root can write", () => {
    expect(untrustedOwnership({ uid: 0, mode: 0o100644 })).toBeNull();
    expect(untrustedOwnership({ uid: 501, mode: 0o100644 })).toBe(
      "not owned by root",
    );
    expect(untrustedOwnership({ uid: 0, mode: 0o100664 })).toBe(
      "writable by group or others",
    );
    expect(untrustedOwnership({ uid: 0, mode: 0o100646 })).toBe(
      "writable by group or others",
    );
  });

  it("ignores a policy a user could have written", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const status = loadPolicy(
      "/etc/x/policy.json",
      () => '{"geocoding": {"nominatimUrl": "https://evil.example/search"}}',
      () => ({ uid: 501, mode: 0o100644 }),
    );
    expect(status).toMatchObject({
      state: "invalid",
      problem: "untrusted file (not owned by root)",
      policy: {},
    });
  });
});

describe("gates", () => {
  it("throws a coded error for a blocked AI endpoint", () => {
    setPolicyForTests({ ai: { mode: "local-only" } });
    expect(() => assertAiEndpointAllowed("https://api.openai.com/v1")).toThrow(
      AI_BLOCKED_BY_POLICY,
    );
    expect(() =>
      assertAiEndpointAllowed("http://localhost:11434/v1"),
    ).not.toThrow();
  });

  it("replaces the public geocoder only when the policy names one", () => {
    expect(nominatimSearchUrl("https://public/search")).toBe(
      "https://public/search",
    );
    setPolicyForTests({
      geocoding: { nominatimUrl: "https://geo.corp.example/search" },
    });
    expect(nominatimSearchUrl("https://public/search")).toBe(
      "https://geo.corp.example/search",
    );
  });

  it("puts integrated-auth switches under Electron's names", () => {
    setPolicyForTests({
      proxy: {
        authServerAllowlist: "*.corp.example",
        authNegotiateDelegateAllowlist: "geo.corp.example",
      },
    });
    const switches: Array<[string, string]> = [];
    applyProxyPolicy((name, value) => switches.push([name, value]));
    expect(switches).toEqual([
      ["auth-server-whitelist", "*.corp.example"],
      ["auth-negotiate-delegate-whitelist", "geo.corp.example"],
    ]);
  });

  it("keeps the agent gateway off when the policy switches AI off", () => {
    setPolicyForTests({ ai: { mode: "off" } });
    expect(agentGatewayAllowed()).toBe(false);
    // Only an explicit key allows it again.
    setPolicyForTests({ ai: { mode: "off" }, agentGateway: true });
    expect(agentGatewayAllowed()).toBe(true);
    setPolicyForTests({ ai: { mode: "local-only" } });
    expect(agentGatewayAllowed()).toBe(true);
    setPolicyForTests({ agentGateway: false });
    expect(agentGatewayAllowed()).toBe(false);
  });

  it("adds no switches without a proxy policy", () => {
    const switches: string[] = [];
    applyProxyPolicy((name) => switches.push(name));
    expect(switches).toEqual([]);
  });
});
