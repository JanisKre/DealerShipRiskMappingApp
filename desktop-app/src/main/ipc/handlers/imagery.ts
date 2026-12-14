import { IPC } from "@shared/ipc-channels";
import { testCustomImagery } from "../../services/custom-imagery.service";
import { selectImageryForView } from "../../services/imagery-source.service";
import { prefetchContextImagery } from "../../services/tiles.service";
import {
  WAYBACK_QUICK_METADATA_MS,
  waybackSiteHistory,
  waybackTimeline,
  waybackVersionImage,
} from "../../services/wayback.service";
import { handle } from "../handle";

/** Aerial imagery: source choice, custom source test, archive timeline. */
export function registerImageryHandlers(): void {
  handle(IPC.imagerySelect, ({ lat, lon, zoom }) =>
    selectImageryForView(lat, lon, zoom),
  );
  handle(IPC.imageryTestCustom, ({ point }) => testCustomImagery(point));
  handle(IPC.imageryTimeline, ({ lat, lon, zoom, quick, site }) => {
    const within = quick ? WAYBACK_QUICK_METADATA_MS : undefined;
    return site
      ? waybackSiteHistory(lat, lon, within)
      : waybackTimeline(lat, lon, zoom, undefined, within);
  });
  handle(IPC.imageryWaybackImage, ({ lat, lon, zoom, version }) =>
    waybackVersionImage(version, lat, lon, zoom),
  );
  handle(IPC.imageryPrefetch, ({ lat, lon }) => {
    prefetchContextImagery(lat, lon);
    return null;
  });
}
