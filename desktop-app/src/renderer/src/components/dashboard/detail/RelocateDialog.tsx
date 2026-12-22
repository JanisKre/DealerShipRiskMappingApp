import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, RefreshCw } from "lucide-react";
import { haversineM } from "@shared/geo";
import { changesPlace, staysOnLot, type SitePlace } from "@shared/relocation";
import type { AnalyzedDealership } from "@shared/types";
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
 */
export function RelocateDialog({
  d,
  open,
  onOpenChange,
}: Readonly<{
  d: AnalyzedDealership;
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

function RelocateForm({
  d,
  onClose,
}: Readonly<{
  d: AnalyzedDealership;
  onClose: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const k = "dashboard.detailDialog.relocate";
  const relocate = useAppStore((s) => s.relocateDealership);
  const dealerships = useAppStore((s) => s.dealerships);
  const blocked = useAppStore((s) =>
    s.analyzing || s.analyzingIds.includes(d.id)
      ? "analyzing"
      : s.pendingAnalysis.some((p) => p.id === d.id)
        ? "pending"
        : null,
  );
  const scanning = useStockScanStore((s) => isScanning(s.progress[d.id]));
  // The site as it was when the dialog opened: what the entries are about.
  const [point, setPoint] = useState({ lat: d.lat, lon: d.lon });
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
  const place: SitePlace = {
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
  const movedM = haversineM(d.lat, d.lon, point.lat, point.lon);
  const changed = changesPlace(d, place);
  const sameLot = staysOnLot(d, place);
  const neighbor =
    movedM > 0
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
          ? t(`${k}.blocked.unchanged`)
          : null;

  async function run(): Promise<void> {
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
        <DialogTitle>{t(`${k}.title`)}</DialogTitle>
        <DialogDescription>
          {t(`${k}.description`, { name: d.name })}
        </DialogDescription>
      </DialogHeader>
      <div className="min-w-0 space-y-4">
        <div className="space-y-1.5">
          <p className="text-sm font-medium">{t(`${k}.position`)}</p>
          <PlaceSearch
            label={t(`${k}.search`)}
            placeholder={t(`${k}.placeholder`)}
            disabled={busy}
            onPick={(s, typedPoint) => {
              setError(null);
              setPoint({ lat: s.lat, lon: s.lon });
              if (!typedPoint) setAddress(s.label);
              else if (haversineM(d.lat, d.lon, s.lat, s.lon) > ADDRESS_HOLDS_M)
                setAddress("");
            }}
          />
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {coordinateLabel(point)}
            {" · "}
            {movedM > 0
              ? t(`${k}.moved`, { distance: distanceText(movedM) })
              : t(`${k}.notMoved`)}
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
        {changed && (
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
          {t(`${k}.apply`)}
        </Button>
      </DialogFooter>
    </>
  );
}
