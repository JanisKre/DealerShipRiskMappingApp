/**
 * Domain types + Zod schemas, shared between main and renderer.
 * The Zod schemas are the single source of truth: runtime validation at the
 * IPC boundary + derived TypeScript types.
 *
 * The definitions live in `shared/types/`, one module per domain; this file
 * re-exports all of them so `import … from "…/shared/types"` keeps working.
 * Add new types to the matching domain module, not here.
 */
export * from "./types/evidence";
export * from "./types/dealership";
export * from "./types/boundary";
export * from "./types/osm";
export * from "./types/detection";
export * from "./types/risk";
export * from "./types/analysis";
export * from "./types/risk-parameters";
export * from "./types/session";
export * from "./types/settings";
export * from "./types/portfolio-metrics";
export * from "./types/import-report";
export * from "./types/chat";
