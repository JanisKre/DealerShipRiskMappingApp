import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertAllowedTileHost,
  fetchCustomTile,
  isForbiddenTileAddress,
} from "./custom-tile-fetch";

afterEach(() => vi.restoreAllMocks());

describe("addresses a user-configured tile server may have", () => {
  it.each([
    "127.0.0.1",
    "127.8.0.3",
    "0.0.0.0",
    "169.254.169.254",
    "224.0.0.1",
    "::1",
    "::",
    "fe80::1",
    "ff02::1",
    "::ffff:127.0.0.1",
    "::ffff:169.254.169.254",
  ])("refuses %s", (address) => {
    expect(isForbiddenTileAddress(address)).toBe(true);
  });

  it.each([
    "8.8.8.8",
    "10.0.0.5",
    "192.168.1.20",
    "172.16.3.4",
    "2a00:1450::1",
  ])("allows %s (public, or a company intranet)", (address) => {
    expect(isForbiddenTileAddress(address)).toBe(false);
  });

  it("checks every address the name resolves to", async () => {
    await expect(
      assertAllowedTileHost("https://tiles.example.test/1/1/1", async () => [
        "93.184.216.34",
        "127.0.0.1",
      ]),
    ).rejects.toThrow(/refused/);
    await expect(
      assertAllowedTileHost("https://tiles.example.test/1/1/1", async () => [
        "93.184.216.34",
      ]),
    ).resolves.toBeUndefined();
    await expect(
      assertAllowedTileHost("https://localhost/1/1/1", async () => []),
    ).rejects.toThrow(/this computer/);
    await expect(
      assertAllowedTileHost("https://[::1]/1/1/1", async () => []),
    ).rejects.toThrow(/refused/);
  });
});

describe("fetchCustomTile", () => {
  it("follows no redirect and makes no request to a refused address", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response("png"));
    const tile = await fetchCustomTile(
      "https://tiles.example.test/1/1/1",
      { retries: 0 },
      async () => ["93.184.216.34"],
    );
    expect(tile.bytes.toString()).toBe("png");
    expect(fetchMock.mock.calls[0][1]?.redirect).toBe("error");

    await expect(
      fetchCustomTile(
        "https://metadata.example.test/latest/meta-data",
        { retries: 0 },
        async () => ["169.254.169.254"],
      ),
    ).rejects.toThrow(/refused/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
