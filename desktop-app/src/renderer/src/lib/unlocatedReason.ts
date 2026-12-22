import type { TFunction } from "i18next";
import { isAddressNotFound, parseDomainError } from "@shared/domain-errors";
import { errorReason } from "./notify";

/**
 * Why a queued row was not taken over, for its line in the location list.
 * The row shows the address itself, so "not found" does not repeat it; an
 * error without a code (free text of a library) is only named as a failure.
 */
export function unlocatedReason(error: string, t: TFunction): string {
  if (isAddressNotFound(error))
    return t("map.locationsPanel.unlocatedNotFound");
  return parseDomainError(error)
    ? errorReason(error).replace(/\.$/, "")
    : t("map.locationsPanel.unlocatedOther");
}
