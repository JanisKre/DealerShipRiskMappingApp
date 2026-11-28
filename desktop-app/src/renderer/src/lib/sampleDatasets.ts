/**
 * Sample portfolios for trying the app: 10 to 500 real dealership locations
 * in Germany from OpenStreetMap (ODbL 1.0), the CSV files in `datasets/data`
 * of this repository (`datasets/README.md`). They ship inside the renderer
 * bundle, one chunk per size loaded on demand, so trying the app needs
 * neither a download nor access to the repository.
 */

export const SAMPLE_SIZES = [10, 50, 100, 250, 500] as const;
export type SampleSize = (typeof SAMPLE_SIZES)[number];

const LOADERS: Record<SampleSize, () => Promise<{ default: string }>> = {
  10: () => import("@datasets/car_dealerships_germany_10.csv?raw"),
  50: () => import("@datasets/car_dealerships_germany_50.csv?raw"),
  100: () => import("@datasets/car_dealerships_germany_100.csv?raw"),
  250: () => import("@datasets/car_dealerships_germany_250.csv?raw"),
  500: () => import("@datasets/car_dealerships_germany_500.csv?raw"),
};

/**
 * The sample of `size` locations as a CSV file, ready for the same import
 * as a file the user picks (column mapping, geocoding, analysis).
 */
export async function loadSampleDataset(size: SampleSize): Promise<File> {
  const { default: text } = await LOADERS[size]();
  return new File([text], `car_dealerships_germany_${size}.csv`, {
    type: "text/csv",
  });
}
