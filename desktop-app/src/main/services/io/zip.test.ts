import { describe, expect, it } from "vitest";
import {
  readZipEntries,
  writeZip,
  ZIP_MAX_ENTRIES,
  ZIP_MAX_ENTRY_BYTES,
  ZIP_MAX_TOTAL_BYTES,
} from "./zip";

/** The archive with its directory listing the one entry `times` times. */
function listed(zip: Buffer, times: number): Buffer {
  const eocd = zip.length - 22;
  const directory = zip.subarray(zip.readUInt32LE(eocd + 16), eocd);
  const end = Buffer.from(zip.subarray(eocd));
  end.writeUInt16LE(times, 8);
  end.writeUInt16LE(times, 10);
  return Buffer.concat([
    zip.subarray(0, eocd - directory.length),
    ...Array<Buffer>(times).fill(directory),
    end,
  ]);
}

describe("limits of the ZIP reader", () => {
  it("counts what all entries unpack to, not only each one", () => {
    const zip = listed(
      writeZip([{ name: "a.xml", data: Buffer.alloc(ZIP_MAX_ENTRY_BYTES) }]),
      ZIP_MAX_TOTAL_BYTES / ZIP_MAX_ENTRY_BYTES + 1,
    );
    expect(zip.length).toBeLessThan(100_000);
    const entries = readZipEntries(zip);
    for (const entry of entries.slice(0, -1)) entry.read();
    expect(() => entries.at(-1)!.read()).toThrow("too large once unpacked");
  });

  it("refuses an archive with too many entries", () => {
    const one = writeZip([{ name: "a.xml", data: Buffer.from("x") }]);
    expect(readZipEntries(listed(one, ZIP_MAX_ENTRIES))).toHaveLength(
      ZIP_MAX_ENTRIES,
    );
    expect(() => readZipEntries(listed(one, ZIP_MAX_ENTRIES + 1))).toThrow(
      "too many files",
    );
  });
});
