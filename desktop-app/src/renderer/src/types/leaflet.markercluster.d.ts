/// <reference types="leaflet.markercluster" />
/**
 * Types for leaflet.markercluster 2 on Leaflet 1.9.
 *
 * The package ships its own types, but they are written for Leaflet 2.0
 * and do not compile against @types/leaflet 1.9; the plugin's README says to
 * keep @types/leaflet.markercluster on 1.9. Those types describe the old
 * global `L.MarkerClusterGroup`, while 2.0 exports the class from the module
 * and no longer sets any global, so this file gives the module's exports the
 * @types classes. tsconfig.web.json maps the `leaflet.markercluster` import
 * here (`paths`); bundling still uses the package itself.
 *
 * `L.markerClusterGroup()` and `new L.MarkerClusterGroup()` still type-check
 * through @types but are undefined at runtime: import the class instead.
 *
 * Remove this file, the `paths` entry and @types/leaflet.markercluster once
 * the app moves to Leaflet 2.
 */
import type * as L from "leaflet";

/** The 1.5 options plus what 2.0 added and the app uses. */
export interface MarkerClusterGroupOptions extends L.MarkerClusterGroupOptions {
  /** Name screen readers announce for a cluster (default "12 markers"). */
  clusterLabel?: (cluster: L.MarkerCluster) => string;
}

export declare class MarkerClusterGroup extends L.MarkerClusterGroup {
  constructor(options?: MarkerClusterGroupOptions);
}

export declare class MarkerCluster extends L.MarkerCluster {}
