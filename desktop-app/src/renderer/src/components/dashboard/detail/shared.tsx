import type { DealershipInput } from "@shared/types";

/** Address without a leading copy of the name ("Autohaus X, 01219 …"). */
export function addressLine(
  d: Pick<DealershipInput, "name" | "address" | "lat" | "lon">,
): string {
  const address =
    d.address ??
    (d.lat != null && d.lon != null
      ? `${d.lat.toFixed(4)}, ${d.lon.toFixed(4)}`
      : "");
  const prefix = `${d.name}, `;
  return address.startsWith(prefix) ? address.slice(prefix.length) : address;
}

/** A labelled figure in a small bordered box. */
export function Metric({
  label,
  value,
}: {
  label: string;
  value: string;
}): React.JSX.Element {
  return (
    <div className="rounded-lg border p-2.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 font-medium">{value}</div>
    </div>
  );
}

export { Disclosure } from "@renderer/components/common/Disclosure";
