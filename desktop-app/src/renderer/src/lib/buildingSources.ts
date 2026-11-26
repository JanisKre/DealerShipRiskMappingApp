import type { TFunction } from "i18next";
import type { BuildingOverlay } from "@shared/building-overlay";

/**
 * The legend's lines about the roof-mask footprints: how many are drawn and
 * from which sources, that they are footprints and not roof edges (and,
 * where height data added them, that canopies are drawn beside them), which
 * source is still loading, and which one did not answer. Without a selected
 * site it says that one is needed.
 */
export function buildingSourceLines(
  state: { overlay: BuildingOverlay | null; loading: boolean },
  t: TFunction,
): string[] {
  const { overlay, loading } = state;
  if (!overlay) {
    return [
      t(loading ? "map.buildings.loading" : "map.buildings.needsSelection"),
    ];
  }
  const name = {
    tiles: t("map.buildings.source.bkg"),
    state: t("map.buildings.source.state", { state: overlay.stateName ?? "" }),
    osm: t("map.buildings.source.osm"),
    heights: t("map.buildings.source.heights"),
  };
  const footprints = overlay.buildings.filter((b) => b.role !== "canopy");
  const canopies = overlay.buildings.length - footprints.length;
  const drawn = {
    tiles: footprints.some((b) => b.source === "bkg"),
    state: footprints.some((b) => b.source === "state"),
    osm: footprints.some((b) => b.source === "osm"),
  };
  const keys = ["tiles", "state", "osm"] as const;
  const used = keys.filter((k) => drawn[k]).map((k) => name[k]);
  const pending = [...keys, "heights" as const]
    .filter((k) => overlay.sources[k] === "pending")
    .map((k) => (k === "state" ? t("map.buildings.stateService") : name[k]));
  // The state service only adds to the tiles; its absence matters when the
  // tiles are missing too.
  const official =
    overlay.sources.tiles === "missing" && overlay.sources.state === "missing";
  const lines = [
    footprints.length === 0
      ? t("map.buildings.none")
      : t("map.buildings.summary", {
          count: footprints.length,
          sources: used.join(", "),
        }),
  ];
  // A roof seen from above is wider than its footprint; said once, so a
  // strip of roof beside an outline is not read as a missing building.
  if (canopies > 0)
    lines.push(t("map.buildings.canopyNote", { count: canopies }));
  else if (footprints.length > 0) lines.push(t("map.buildings.footprintNote"));
  if (pending.length > 0) {
    lines.push(
      t("map.buildings.pendingSources", { sources: pending.join(", ") }),
    );
  }
  if (official) lines.push(t("map.buildings.officialMissing"));
  if (overlay.sources.osm === "missing")
    lines.push(t("map.buildings.osmMissing"));
  if (overlay.sources.heights === "missing")
    lines.push(t("map.buildings.heightsMissing"));
  if (overlay.truncated) lines.push(t("map.buildings.truncated"));
  if (overlay.vehiclesOnRoofs > 0) {
    lines.push(
      t("map.buildings.vehiclesOnRoofs", { count: overlay.vehiclesOnRoofs }),
    );
  }
  return lines;
}
