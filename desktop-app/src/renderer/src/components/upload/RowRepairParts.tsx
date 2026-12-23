import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { capabilitiesFor } from "@shared/llm-capabilities";
import { Check, Loader2, Sparkles, X } from "lucide-react";
import {
  ADDRESS_REPAIR_MAX_ROWS,
  aiRepairRoute,
  type AddressRepairRow,
  type AiRepairRoute,
} from "@shared/address-repair";
import { Button } from "@renderer/components/ui/button";
import { Checkbox } from "@renderer/components/ui/checkbox";
import { Label } from "@renderer/components/ui/label";
import { notify } from "@renderer/lib/notify";
import { useLlmReady } from "@renderer/lib/useLlmReady";
import { geocodePrecision } from "./importPreview";
import { aiRepairs, type GeocodeLabel, type RowRepair } from "./rowRepair";

/**
 * The repair suggestion of one import row as a change: the address as in
 * the file, struck through, and the corrected one the geocoder found.
 * Nothing changes until "Übernehmen".
 */
export function RowRepairDiff({
  repair,
  onAccept,
  onDismiss,
}: Readonly<{
  repair: RowRepair;
  onAccept: () => void;
  onDismiss: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const k = "importPreview.repair";
  // A hit on the street alone does not confirm the house number: say so
  // before the suggestion is taken, as the placement column does after.
  const precision = geocodePrecision(repair.to, repair.label);
  return (
    <div className="mt-1 space-y-0.5 rounded-md border bg-muted/40 px-2 py-1.5 text-xs">
      <p className="font-medium">
        {repair.source === "ai"
          ? t(`${k}.fromAi`)
          : t(`${k}.fromRules`, {
              fixes: repair.fixes.map((f) => t(`${k}.fix.${f}`)).join(", "),
            })}
      </p>
      <p className="break-words text-muted-foreground line-through">
        {repair.from}
      </p>
      <p className="break-words">{repair.to}</p>
      <p className="break-words text-muted-foreground">
        {t(`${k}.found`, { label: repair.label })}
      </p>
      {precision.kind !== "exact" && (
        <p className="break-words text-warning-foreground">
          {precision.kind === "postcodeDiffers"
            ? t("importPreview.postcodeDiffers", {
                requested: precision.requested,
                found: precision.found,
              })
            : t("importPreview.streetOnly", {
                number: precision.houseNumber,
              })}
        </p>
      )}
      <div className="flex gap-1 pt-0.5">
        <Button size="xs" onClick={onAccept}>
          <Check />
          {t(`${k}.accept`)}
        </Button>
        <Button size="xs" variant="ghost" onClick={onDismiss}>
          <X />
          {t(`${k}.dismiss`)}
        </Button>
      </div>
    </div>
  );
}

/** The host of an origin, for the opt-in sentence. */
function hostOf(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}

/**
 * "AI suggestion" for rows still not found after the fixed repair. A model
 * on this computer is asked directly; a cloud provider only after the
 * opt-in of this run, which names the provider and says that the addresses
 * are sent. Hidden without a provider or when the policy forbids it.
 */
export function AiRepairButton({
  rows,
  geocode,
  onRepairs,
}: Readonly<{
  rows: AddressRepairRow[];
  geocode: GeocodeLabel;
  onRepairs: (repairs: Record<string, RowRepair>) => void;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const k = "importPreview.repair";
  const ready = useLlmReady("json");
  const [route, setRoute] = useState<AiRepairRoute>({ kind: "off" });
  // The opt-in holds for this dialog only: never stored.
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef(false);
  useEffect(() => {
    let cancelled = false;
    cancelRef.current = false;
    void Promise.all([window.api.getSettings(), window.api.getPolicy()])
      .then(([settings, policy]) => {
        if (cancelled) return;
        const probed = capabilitiesFor(settings.llmCapabilities, settings.llm);
        setRoute(
          aiRepairRoute(settings.llm, policy.policy, probed?.remoteOrigin),
        );
      })
      .catch(() => {
        if (!cancelled) setRoute({ kind: "off" });
      });
    return () => {
      cancelled = true;
      cancelRef.current = true;
    };
  }, []);

  if (!ready || route.kind === "off" || rows.length === 0) return null;
  const count = Math.min(rows.length, ADDRESS_REPAIR_MAX_ROWS);
  const allowed = route.kind === "local" || consent;

  async function run(): Promise<void> {
    setBusy(true);
    try {
      const found = await aiRepairs(
        rows,
        (batch) =>
          window.api.suggestAddressRepairs({
            rows: batch,
            ...(route.kind === "cloud" ? { consentOrigin: route.origin } : {}),
          }),
        geocode,
        () => cancelRef.current,
      );
      const n = Object.keys(found).length;
      if (n === 0) notify.info(t(`${k}.aiNone`));
      else notify.success(t(`${k}.aiFound`, { count: n }));
      onRepairs(found);
    } catch (error) {
      notify.error(t(`${k}.aiFailed`), { cause: error });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {route.kind === "cloud" && (
        <div className="flex items-start gap-1.5">
          <Checkbox
            id="address-repair-consent"
            checked={consent}
            onCheckedChange={(v) => setConsent(v === true)}
          />
          <Label
            htmlFor="address-repair-consent"
            className="max-w-xs text-xs font-normal leading-snug"
          >
            {t(`${k}.consent`, { count, host: hostOf(route.origin) })}
          </Label>
        </div>
      )}
      <Button
        size="xs"
        variant="ghost"
        disabled={busy || !allowed}
        onClick={() => void run()}
      >
        {busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
        {route.kind === "local"
          ? t(`${k}.aiLocal`, { count })
          : t(`${k}.aiCloud`, { count })}
      </Button>
    </div>
  );
}
