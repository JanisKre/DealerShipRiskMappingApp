import type { IpcRequest } from "@shared/ipc-schema";
import { isStoredEventId, type HailEventDetail } from "@shared/hail-events";

/**
 * How an export names the event on the map: a stored or radar event by its
 * id (the main process reads it again), a storm that was only generated
 * here with its cells. Null when the event is neither.
 */
export function exportedEventOf(
  detail: HailEventDetail,
  searched?: number,
): IpcRequest["report:hailEvent"]["event"] | null {
  const { id, source, name } = detail.summary;
  if (isStoredEventId(id) || source === "radar") return { id };
  if (source !== "simulation" && source !== "drawn") return null;
  return {
    source,
    name: (name ?? "").slice(0, 200),
    cells: detail.cells,
    ...(searched != null ? { searched } : {}),
  };
}
