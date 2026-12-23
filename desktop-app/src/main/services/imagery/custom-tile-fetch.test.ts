import { afterEach, describe, expect, it, vi } from "vitest";
import { assertAllowedTileHost, fetchCustomTile } from "./custom-tile-fetch";

afterEach(() => vi.restoreAllMocks());

describe("addresses a user-configured tile server may have", () => {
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
    ).rejects.toThrow(/refused/);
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
