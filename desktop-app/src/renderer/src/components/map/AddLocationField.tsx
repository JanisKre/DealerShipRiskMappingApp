import { useTranslation } from "react-i18next";
import type { PlaceSuggestion } from "@shared/ipc-schema";
import { notify } from "@renderer/lib/notify";
import { nameForPlace } from "@renderer/lib/placeName";
import { useAppStore } from "@renderer/store/appStore";
import { PlaceSearch } from "./PlaceSearch";

/**
 * The search field that adds a location by name or address. Selecting a
 * suggestion adds the location directly to the portfolio; the
 * auto-selection in `addAndAnalyze` makes the map fly to it. Escape closes
 * the field.
 */
export function AddLocationField({
  onDone,
}: Readonly<{
  /** `added`: a suggestion was picked (false: closed with Escape). */
  onDone: (added: boolean) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();

  function add(s: PlaceSuggestion, typedPoint: boolean): void {
    const name = nameForPlace(s, useAppStore.getState().dealerships);
    void useAppStore
      .getState()
      .addAndAnalyze([
        {
          id: crypto.randomUUID(),
          name,
          // Coordinates are no address to look a parcel up by.
          address: typedPoint ? undefined : s.label,
          lat: s.lat,
          lon: s.lon,
        },
      ])
      .then((skipped) => {
        // Already in the portfolio: say so instead of doing nothing.
        if (skipped > 0)
          notify.info(t("start.duplicatesSkipped", { count: skipped }));
        else notify.success(t("map.locationsPanel.added", { name }));
      })
      .catch((err: unknown) => {
        console.error("Adding the location failed:", err);
      });
    onDone(true);
  }

  return (
    <PlaceSearch
      label={t("map.locationsPanel.addAddress")}
      placeholder={t("map.locationsPanel.addressPlaceholder")}
      onPick={add}
      onEscape={() => onDone(false)}
      directoryHints
    />
  );
}
