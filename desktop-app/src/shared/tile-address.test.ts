import { describe, expect, it } from "vitest";
import { isForbiddenTileHost } from "./tile-address";

describe("addresses a user-configured tile server may have", () => {
  it.each([
    "localhost",
    "tiles.localhost",
    "localhost.",
    "127.0.0.1",
    "127.8.0.3",
    "127.0.0.1.",
    "0.0.0.0",
    "169.254.169.254",
    "224.0.0.1",
    "::1",
    "::",
    "fe80::1",
    "fe80::1%en0",
    "febf::1",
    "ff02::1",
    "::ffff:127.0.0.1",
    "::ffff:169.254.169.254",
    "::127.0.0.1",
    "64:ff9b::7f00:1",
    "2002:7f00:1::",
    "1:2:3",
  ])("refuses %s", (host) => {
    expect(isForbiddenTileHost(host)).toBe(true);
  });

  it.each([
    "8.8.8.8",
    "10.0.0.5",
    "192.168.1.20",
    "172.16.3.4",
    "2a00:1450::1",
    "fd00::5",
    "::ffff:10.0.0.5",
    "64:ff9b::808:808",
    "tiles.example.com",
    "localhost.example.com",
  ])("allows %s (public, or a company intranet)", (host) => {
    expect(isForbiddenTileHost(host)).toBe(false);
  });

  it("reads an address the way a URL writes it", () => {
    for (const url of [
      "https://2130706433/",
      "https://0x7f.1/",
      "https://[::ffff:127.0.0.1]/",
      "https://[0:0:0:0:0:0:0:1]/",
      "https://LOCALHOST/",
    ])
      expect(isForbiddenTileHost(new URL(url).hostname), url).toBe(true);
  });
});
