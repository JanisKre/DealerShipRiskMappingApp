import type { Lockfile, ShippedPackage } from "./shipped-packages.mjs";

export interface SbomComponent {
  "bom-ref": string;
  type: string;
  name: string;
  version: string;
  purl?: string;
  cpe?: string;
  hashes?: { alg: string; content: string }[];
}
export function createSbom(input: {
  app: { name: string; version: string; license: string };
  lock: Lockfile;
  packages: ShippedPackage[];
  runtime: { chrome?: string; node?: string; v8?: string };
}): {
  specVersion: string;
  components: SbomComponent[];
  dependencies: { ref: string; dependsOn: string[] }[];
};
