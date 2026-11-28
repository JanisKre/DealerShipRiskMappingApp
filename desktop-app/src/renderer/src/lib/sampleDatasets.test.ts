import { describe, expect, it } from "vitest";
import { SAMPLE_SIZES, loadSampleDataset } from "./sampleDatasets";

describe("loadSampleDataset", () => {
  it.each(SAMPLE_SIZES)(
    "bundles the %i-location sample as a CSV file with that many rows",
    async (size) => {
      const file = await loadSampleDataset(size);
      expect(file.name).toBe(`car_dealerships_germany_${size}.csv`);
      expect(file.type).toBe("text/csv");
      const lines = (await file.text()).trim().split(/\r?\n/);
      expect(lines[0]).toContain('"Latitude","Longitude"');
      expect(lines).toHaveLength(size + 1);
    },
  );
});
