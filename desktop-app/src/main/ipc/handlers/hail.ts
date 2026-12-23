import { IPC } from "@shared/ipc-channels";
import {
  asIfHistory,
  suggestHistoricDays,
} from "../../services/hail/hail-history/as-if-history.service";
import {
  deleteImportedEvent,
  hailEventDetail,
  importFootprint,
  listHailEvents,
  loadHistoricDay,
  saveScenario,
} from "../../services/hail/hail-history/hail-events.service";
import { getHailHistory } from "../../services/hail/hail-history/hail-history.service";
import { radarHailAt } from "../../services/hail/hail-history/radar-hail.service";
import { getHailZoneOverlay } from "../../services/hail/hail-zone-overlay/overlay.service";
import {
  hailAssess,
  hailModelStatus,
  hailPortfolio,
  installHailModel,
  removeHailModel,
} from "../../services/hail/hail-model/hail-model.service";
import { fetchWeather } from "../../services/hail/weather.service";
import type { HailProgress } from "@shared/hail-engine/contract";
import { handle, mainWindow } from "../handle";

/** Progress of the hail engine to the window (one simulation at a time). */
function sendHailProgress(progress: HailProgress): void {
  const window = mainWindow();
  if (window && !window.webContents.isDestroyed())
    window.webContents.send(IPC.hailModelProgress, progress);
}

/** Weather, hail history, radar hail events, hail model and zone overlay. */
export function registerHailHandlers(): void {
  handle(IPC.fetchWeather, ({ lat, lon }) => fetchWeather(lat, lon));
  handle(IPC.hailHistory, ({ lat, lon }) => getHailHistory(lat, lon));
  handle(IPC.radarHail, ({ lat, lon }) => radarHailAt(lat, lon));
  handle(IPC.hailEventsList, () => listHailEvents());
  handle(IPC.hailEventsGet, ({ id }) => hailEventDetail(id));
  handle(IPC.hailEventsImport, ({ name, content }) =>
    importFootprint(content, name),
  );
  handle(IPC.hailEventsDelete, ({ id }) => deleteImportedEvent(id));
  handle(IPC.hailEventsLoadHistoric, ({ day }) => loadHistoricDay(day));
  handle(IPC.hailEventsAsIf, (request) => asIfHistory(request));
  handle(IPC.hailEventsSuggestDays, ({ sites }) => suggestHistoricDays(sites));
  handle(IPC.hailEventsSave, ({ name, source, cells }) =>
    saveScenario(name, source, cells),
  );
  handle(IPC.hailZoneOverlay, () => getHailZoneOverlay());
  handle(IPC.hailModelStatus, () => hailModelStatus());
  handle(IPC.hailModelInstall, () => installHailModel(mainWindow()));
  handle(IPC.hailModelRemove, () => removeHailModel());
  handle(IPC.hailModelPortfolio, ({ sites }) =>
    hailPortfolio(sites, sendHailProgress),
  );
  handle(IPC.hailModelAssess, ({ book, candidates }) =>
    hailAssess(book, candidates, sendHailProgress),
  );
}
