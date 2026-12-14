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
import { fetchWeather } from "../../services/hail/weather.service";
import { handle } from "../handle";

/** Weather, observed hail history, radar hail events and the zone overlay. */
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
}
