import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  refusedEgressHost,
  setConfiguredEgressHosts,
  setEgressEnforced,
} from "./egress";

beforeEach(() => {
  setEgressEnforced(true);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  setConfiguredEgressHosts(null);
  setEgressEnforced(false);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("refusedEgressHost", () => {
  it("lets built-in services and this computer through without settings", () => {
    const supplier = vi.fn(() => []);
    setConfiguredEgressHosts(supplier);
    expect(refusedEgressHost("https://api.github.com/repos/x")).toBeNull();
    expect(refusedEgressHost("http://localhost:11434/api/tags")).toBeNull();
    // The settings are not read for them.
    expect(supplier).not.toHaveBeenCalled();
  });

  it("names the host of a request that goes nowhere the app knows", () => {
    expect(refusedEgressHost("https://evil.example/collect")).toBe(
      "evil.example",
    );
    expect(refusedEgressHost("https://evil.example:8443/x")).toBe(
      "evil.example:8443",
    );
    expect(refusedEgressHost("nonsense")).toBe("invalid URL");
  });

  it("allows the hosts the settings supply", () => {
    setConfiguredEgressHosts(() => ["ai.corp.example"]);
    expect(refusedEgressHost("https://ai.corp.example/v1/chat")).toBeNull();
    expect(refusedEgressHost("https://other.example/")).toBe("other.example");
  });

  it("allows an address saved a moment ago at once", () => {
    let hosts: string[] = ["a.example"];
    setConfiguredEgressHosts(() => hosts);
    expect(refusedEgressHost("https://a.example/")).toBeNull();
    hosts = ["a.example", "b.example"];
    expect(refusedEgressHost("https://b.example/")).toBeNull();
  });

  it("does not read the settings for every tile of an allowed server", () => {
    const supplier = vi.fn(() => ["tiles.corp.example"]);
    setConfiguredEgressHosts(supplier);
    for (let i = 0; i < 50; i++)
      expect(refusedEgressHost(`https://tiles.corp.example/${i}`)).toBeNull();
    expect(supplier).toHaveBeenCalledTimes(1);
  });

  it("forgets a removed address after the short cache", () => {
    vi.useFakeTimers();
    let hosts: string[] = ["a.example"];
    setConfiguredEgressHosts(() => hosts);
    expect(refusedEgressHost("https://a.example/")).toBeNull();
    hosts = [];
    vi.advanceTimersByTime(2_500);
    expect(refusedEgressHost("https://a.example/")).toBe("a.example");
  });

  it("allows built-in services only when the settings cannot be read", () => {
    setConfiguredEgressHosts(() => {
      throw new Error("database closed");
    });
    expect(refusedEgressHost("https://ai.corp.example/")).toBe(
      "ai.corp.example",
    );
    expect(refusedEgressHost("https://github.com/")).toBeNull();
  });

  it("logs a refused host once", () => {
    const warn = vi.mocked(console.warn);
    refusedEgressHost("https://logged-once.example/a");
    refusedEgressHost("https://logged-once.example/b");
    expect(
      warn.mock.calls.filter((c) => String(c[0]).includes("logged-once")),
    ).toHaveLength(1);
  });
});
