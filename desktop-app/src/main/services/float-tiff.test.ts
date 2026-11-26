import { describe, expect, it } from "vitest";
import { FLOAT_TIFF_MAX_CELLS, readFloatTiff } from "./float-tiff";
import { floatTiff } from "./float-tiff.fixture";

describe("readFloatTiff", () => {
  const values = Array.from({ length: 12 }, (_, i) => i * 1.5);

  it("reads strips, little- and big-endian", () => {
    for (const bigEndian of [false, true]) {
      const raster = readFloatTiff(
        floatTiff({ width: 4, height: 3, values, rowsPerStrip: 2, bigEndian }),
      );
      expect(raster.width).toBe(4);
      expect(raster.height).toBe(3);
      expect(Array.from(raster.values)).toEqual(values);
      expect(raster.noData).toBeNull();
    }
  });

  it("reads tiles, cutting the padding at the edges", () => {
    const raster = readFloatTiff(
      floatTiff({ width: 4, height: 3, values, tile: 16 }),
    );
    expect(Array.from(raster.values)).toEqual(values);
  });

  it("reads the GDAL no-data value", () => {
    const raster = readFloatTiff(
      floatTiff({ width: 4, height: 3, values, noData: "-9999" }),
    );
    expect(raster.noData).toBe(-9999);
  });

  it("refuses compressed, integer, oversized and truncated files", () => {
    expect(() =>
      readFloatTiff(floatTiff({ width: 4, height: 3, values, compression: 5 })),
    ).toThrow(/compressed/);
    expect(() =>
      readFloatTiff(floatTiff({ width: 4, height: 3, values, bits: 16 })),
    ).toThrow(/float/);
    expect(() =>
      readFloatTiff(
        floatTiff({ width: FLOAT_TIFF_MAX_CELLS, height: 2, values: [] }),
      ),
    ).toThrow(/size/);
    const whole = floatTiff({ width: 4, height: 3, values });
    expect(() => readFloatTiff(whole.subarray(0, 20))).toThrow();
    expect(() =>
      readFloatTiff(new TextEncoder().encode('<?xml version="1.0"?>')),
    ).toThrow(/not a TIFF/);
  });
});
