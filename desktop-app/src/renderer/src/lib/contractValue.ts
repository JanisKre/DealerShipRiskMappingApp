import type { TFunction } from "i18next";
import type { ContractFieldChange } from "@shared/renewal";
import { eur } from "@renderer/lib/format";

/** A contract value as the preview shows it ("1.200.000 €", "Bestand"). */
export function contractValueText(
  t: TFunction,
  field: ContractFieldChange["field"],
  value: ContractFieldChange["before"],
): string {
  if (value === undefined) return "–";
  if (typeof value === "boolean")
    return value ? t("workflow.business.existing") : t("workflow.business.new");
  if (typeof value === "number")
    return field === "assetValue" ||
      field === "vehicleValueEur" ||
      field === "productLimitEur" ||
      field === "deductibleEur"
      ? eur(value)
      : String(value);
  return value;
}
