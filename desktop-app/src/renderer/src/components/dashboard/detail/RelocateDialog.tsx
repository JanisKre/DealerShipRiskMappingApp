import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, RefreshCw } from "lucide-react";
import { haversineM } from "@shared/geo";
import { changesPlace, staysOnLot, type SitePlace } from "@shared/relocation";
import type { AnalyzedDealership, DealershipInput } from "@shared/types";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import { PlaceSearch } from "@renderer/components/map/PlaceSearch";
import { distanceText } from "@renderer/lib/format";
import { errorReason, notify } from "@renderer/lib/notify";
import { coordinateLabel } from "@renderer/lib/placeName";
import {
  forgetStockScan,
  isScanning,
  useStockScanStore,
} from "@renderer/lib/useStockSeries";
import { useAppStore } from "@renderer/store/appStore";
import { addressLine } from "./shared";

/** Another site this close is probably the same business. */
const NEIGHBOR_M = 150;
/** Beyond this, typed coordinates make the old address wrong for sure. */
const ADDRESS_HOLDS_M = 1_000;

/**
 * Corrects the address or position of a stored site: a place from the
 * search or typed coordinates, and the address text beside it. Says before
 * the click what the new analysis keeps and what it starts again
 * (shared/relocation.ts). A failure leaves the site and the entries as
 * they were.
 *
 * Also gives an imported row whose address was not found its place: the
 * search starts with the address of the file, and the row is analysed with
 * everything else the file said about it.
 */
export function RelocateDialog({
  d,
  open,
  onOpenChange,
}: Readonly<{
  /** A stored site, or an imported row without coordinates. */
  d: AnalyzedDealership | DealershipInput;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}>): React.JSX.Element {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        // The site detail behind steps through the sites with these keys.
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight")
            e.stopPropagation();
        }}
      >
        <RelocateForm key={d.id} d={d} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function isLocated(
  d: AnalyzedDealership | DealershipInput,
): d is AnalyzedDealership {
  return d.lat != null && d.lon != null;
}

function RelocateForm({
  d,
  onClose,
}: Readonly<{
  d: AnalyzedDealership | DealershipInput;
  onClose: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const k = "dashboard.detailDialog.relocate";
  const site = isLocated(d) ? d : null;
  const relocate = useAppStore((s) => s.relocateDealership);
  const locateInput = useAppStore((s) => s.locateInput);
  const dealerships = useAppStore((s) => s.dealerships);
  const blocked = useAppStore((s) =>
    // A row that failed is out of the batch; one still queued is in it.
    (s.analyzing && (site != null || s.analysisErrors[d.id] == null)) ||
    s.analyzingIds.includes(d.id)
      ? "analyzing"
      : site != null && s.pendingAnalysis.some((p) => p.id === d.id)
        ? "pending"
        : null,
  );
  const scanning = useStockScanStore((s) => isScanning(s.progress[d.id]));
  // The site as it was when the dialog opened: what the entries are about.
  const [point, setPoint] = useState(
    site ? { lat: site.lat, lon: site.lon } : null,
  );
  const stored = d.address ? addressLine(d) : "";
  const [address, setAddress] = useState(stored);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const text = address.trim();
  const place: SitePlace | null = point && {
    ...point,
    // Untouched, the address keeps its stored form ("Name, street …").
    ...(text === stored
      ? d.address
        ? { address: d.address }
        : {}
      : text
        ? { address: text }
        : {}),
  };
  const movedM =
    site && point ? haversineM(site.lat, site.lon, point.lat, point.lon) : 0;
  const changed = place != null && (!site || changesPlace(site, place));
  const sameLot = site != null && place != null && staysOnLot(site, place);
  const neighbor =
    point && (!site || movedM > 0)
      ? dealerships
          .filter((x) => x.id !== d.id && x.lat != null && x.lon != null)
          .map((x) => ({
            name: x.name,
            m: haversineM(x.lat, x.lon, point.lat, point.lon),
          }))
          .filter((x) => x.m < NEIGHBOR_M)
          .sort((a, b) => a.m - b.m)[0]
      : undefined;
  const reason = busy
    ? null
    : blocked
      ? t(`${k}.blocked.${blocked}`)
      : scanning
        ? t(`${k}.blocked.scanning`)
        : !changed
          ? t(site ? `${k}.blocked.unchanged` : `${k}.blocked.noPoint`)
          : null;

  async function run(): Promise<void> {
    if (!place) return;
    if (!site) {
      // From here on a new site like any other: on the map at once, with
      // the progress and the errors of the analysis shown there.
      void locateInput(d.id, place).catch((cause: unknown) => {
        console.error(`Locating ${d.name} failed:`, cause);
        notify.error(t(`${k}.failed`, { name: d.name }), { cause });
      });
      onClose();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const stored = await relocate(d.id, place);
      if (stored) {
        if (!sameLot) forgetStockScan(d.id);
        notify.success(t(`${k}.done`, { name: d.name }));
      }
      if (mounted.current) onClose();
    } catch (cause) {
      console.error(`Correcting the place of ${d.name} failed:`, cause);
      if (mounted.current) setError(cause);
      else notify.error(t(`${k}.failed`, { name: d.name }), { cause });
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t(site ? `${k}.title` : `${k}.rowTitle`)}</DialogTitle>
        <DialogDescription>
          {t(site ? `${k}.description` : `${k}.rowDescription`, {
            name: d.name,
          })}
        </DialogDescription>
      </DialogHeader>
      <div className="min-w-0 space-y-4">
        <div className="space-y-1.5">
          <p className="text-sm font-medium">{t(`${k}.position`)}</p>
          <PlaceSearch
            label={t(`${k}.search`)}
            placeholder={t(`${k}.placeholder`)}
            initialValue={site ? "" : stored}
            disabled={busy}
            onPick={(s, typedPoint) => {
              setError(null);
              setPoint({ lat: s.lat, lon: s.lon });
              if (!typedPoint) setAddress(s.label);
              else if (
                site &&
                haversineM(site.lat, site.lon, s.lat, s.lon) > ADDRESS_HOLDS_M
              )
                setAddress("");
            }}
          />
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {[
              point && coordinateLabel(point),
              site &&
                (movedM > 0
                  ? t(`${k}.moved`, { distance: distanceText(movedM) })
                  : t(`${k}.notMoved`)),
            ]
              .filter(Boolean)
              .join(" · ") || t(`${k}.noPosition`)}
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="relocate-address">{t(`${k}.address`)}</Label>
          <Input
            id="relocate-address"
            value={address}
            maxLength={300}
            disabled={busy}
            aria-describedby="relocate-address-hint"
            onChange={(e) => {
              setError(null);
              setAddress(e.target.value);
            }}
          />
          <p
            id="relocate-address-hint"
            className="text-xs text-muted-foreground"
          >
            {t(`${k}.addressHint`)}
          </p>
        </div>
        {neighbor && (
          <Alert variant="warning">
            <AlertDescription>
              {t(`${k}.neighbor`, {
                name: neighbor.name,
                distance: distanceText(neighbor.m),
              })}
            </AlertDescription>
          </Alert>
        )}
        {site && changed && (
          <Alert variant={sameLot ? undefined : "warning"}>
            <AlertTitle>
              {t(sameLot ? `${k}.sameLotTitle` : `${k}.otherLotTitle`)}
            </AlertTitle>
            <AlertDescription>
              {t(sameLot ? `${k}.sameLot` : `${k}.otherLot`)}
            </AlertDescription>
          </Alert>
        )}
        {error != null && (
          <Alert variant="destructive">
            <AlertTitle>{t(`${k}.failed`, { name: d.name })}</AlertTitle>
            <AlertDescription>{errorReason(error)}</AlertDescription>
          </Alert>
        )}
      </div>
      <DialogFooter className="items-center">
        <p
          role="status"
          className="mr-auto min-w-0 text-xs text-muted-foreground"
        >
          {busy ? t(`${k}.running`) : reason}
        </p>
        <Button variant="outline" onClick={onClose}>
          {t(busy ? "common.close" : "common.cancel")}
        </Button>
        <Button disabled={busy || reason != null} onClick={() => void run()}>
          {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          {t(site ? `${k}.apply` : `${k}.rowApply`)}
        </Button>
      </DialogFooter>
    </>
  );
}
