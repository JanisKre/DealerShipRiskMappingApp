import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Check,
  LandPlot,
  Loader2,
  MapPin,
  Pencil,
  Search,
  Spline,
  X,
} from "lucide-react";
import type { AnalyzedDealership, BoundaryGeometry } from "@shared/types";
import {
  addParcels,
  coveredShare,
  manualBoundary,
  PARCEL_INSIDE_SHARE,
  type AddressParcels,
} from "@shared/parcel-picker";
import {
  Alert,
  AlertActions,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import { num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import { useParcelPickerStore, type BoundaryTool } from "./parcelPickerStore";

const MAP_NOTICE = "max-w-[28rem]";

/**
 * Boundary editing is on: the three ways to change an outline
 * (docs/boundary-editing.md) and "Done". Points, the default, drags the
 * corners of every visible outline; parcels and address act on the
 * selected site.
 */
export function BoundaryEditingNotice({
  site,
  onFrame,
}: Readonly<{
  site: AnalyzedDealership | null;
  /** Fits the map to a geometry, e.g. the outline with a looked-up address. */
  onFrame: (geometry: BoundaryGeometry) => void;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const editing = useMapStore((s) => s.editing);
  const setEditing = useMapStore((s) => s.setEditing);
  const tool = useParcelPickerStore((s) => s.tool);
  const setTool = useParcelPickerStore((s) => s.setTool);
  const status = useParcelPickerStore((s) => s.status);
  const origin = useParcelPickerStore((s) => s.origin);
  const pickerSite = useParcelPickerStore((s) => s.siteId);
  const setPreview = useParcelPickerStore((s) => s.setPreview);

  // Every edit starts with the corner points, the familiar tool.
  useEffect(() => {
    if (editing) setTool("points");
  }, [editing, setTool]);
  // A lookup belongs to the edit it was made in.
  useEffect(() => {
    if (!editing || tool !== "address") setPreview(null);
  }, [editing, tool, setPreview]);

  if (!editing) return null;
  const hasSite = site?.boundary != null;
  const loaded = pickerSite === site?.id;
  return (
    <Alert
      floating
      variant="info"
      icon={Pencil}
      className={MAP_NOTICE}
      aside={
        <Button
          type="button"
          size="xs"
          className="shrink-0"
          onClick={() => setEditing(false)}
        >
          <Check />
          {t("map.page.editingDone")}
        </Button>
      }
    >
      <AlertTitle>{t("map.page.editingTitle")}</AlertTitle>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        className="mt-1.5 w-full"
        value={tool}
        aria-label={t("map.boundaryTools.toolLabel")}
        onValueChange={(value) => {
          if (value) setTool(value as BoundaryTool);
        }}
      >
        <ToggleGroupItem value="points">
          <Spline />
          {t("map.boundaryTools.points")}
        </ToggleGroupItem>
        <ToggleGroupItem value="parcels">
          <LandPlot />
          {t("map.boundaryTools.parcels")}
        </ToggleGroupItem>
        <ToggleGroupItem value="address">
          <MapPin />
          {t("map.boundaryTools.address")}
        </ToggleGroupItem>
      </ToggleGroup>
      <AlertDescription className="mt-1.5">
        {tool === "points"
          ? t("map.page.editingHint")
          : !hasSite
            ? t("map.boundaryTools.selectSite")
            : tool === "address"
              ? t("map.boundaryTools.addressHint")
              : parcelHint(t, loaded ? status : "loading", origin)}
      </AlertDescription>
      {tool === "address" && hasSite && site && (
        <AddressForm key={site.id} site={site} onFrame={onFrame} />
      )}
    </Alert>
  );
}

function parcelHint(
  t: (key: string) => string,
  status: ReturnType<typeof useParcelPickerStore.getState>["status"],
  origin: ReturnType<typeof useParcelPickerStore.getState>["origin"],
): string {
  if (status === "loading" || status === "idle")
    return t("map.boundaryTools.parcelsLoading");
  if (status === "unavailable")
    return t("map.boundaryTools.parcelsUnavailable");
  if (status === "empty") return t("map.boundaryTools.parcelsEmpty");
  return [
    t("map.boundaryTools.parcelsHint"),
    status === "partial" ? t("map.boundaryTools.parcelsPartial") : null,
    origin === "parcelMap" ? t("map.boundaryTools.parcelsTraced") : null,
  ]
    .filter(Boolean)
    .join(" ");
}

/** Looks up a further address of the site and adds its parcels on request. */
function AddressForm({
  site,
  onFrame,
}: Readonly<{
  site: AnalyzedDealership;
  onFrame: (geometry: BoundaryGeometry) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const updateBoundary = useAppStore((s) => s.updateBoundaryAndRescore);
  const updateMeta = useAppStore((s) => s.updateDealershipMeta);
  const preview = useParcelPickerStore((s) => s.preview);
  const setPreview = useParcelPickerStore((s) => s.setPreview);
  const addKnown = useParcelPickerStore((s) => s.addKnown);
  const knownOrigin = useParcelPickerStore((s) => s.origin);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const result = preview?.siteId === site.id ? preview.result : null;
  const boundary = site.boundary!;
  // Parcels of the address not yet in the outline.
  const fresh = useMemo(
    () =>
      result?.status === "found"
        ? result.parcels.filter(
            (parcel) =>
              coveredShare(parcel, boundary.polygon) < PARCEL_INSIDE_SHARE,
          )
        : [],
    [result, boundary.polygon],
  );
  const freshArea = fresh.reduce((sum, parcel) => sum + parcel.areaSqm, 0);

  async function search(): Promise<void> {
    if (text.trim().length < 3 || busy) return;
    setBusy(true);
    try {
      const found = await window.api.parcelsForAddress(
        text,
        site.lat,
        site.lon,
        site.address,
      );
      setPreview({ siteId: site.id, result: found });
      if (found.status === "found") {
        onFrame(addParcels(boundary.polygon, found.parcels));
      }
    } catch (error) {
      notify.failed(error, t("map.boundaryTools.addressFailed"));
    } finally {
      setBusy(false);
    }
  }

  function add(): void {
    if (!result || fresh.length === 0) return;
    const geometry = addParcels(boundary.polygon, fresh);
    // Kept on the site, so a later analysis takes these parcels as well.
    if (result.query && !(site.siteAddresses ?? []).includes(result.query)) {
      updateMeta(site.id, {
        siteAddresses: [...(site.siteAddresses ?? []), result.query].slice(-20),
      });
    }
    void updateBoundary(
      site.id,
      manualBoundary(boundary, geometry, {
        origin: result.origin ?? knownOrigin,
        ...(result.query ? { addresses: [result.query] } : {}),
      }),
    );
    addKnown(result.parcels);
    setPreview(null);
    setText("");
    notify.success(
      t("map.boundaryTools.addressAdded", {
        address: result.query ?? text,
        count: fresh.length,
      }),
    );
  }

  return (
    <div className="mt-2 space-y-1.5">
      <form
        className="flex gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <Input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={t("map.boundaryTools.addressPlaceholder")}
          aria-label={t("map.boundaryTools.addressLabel")}
          className="h-7 text-xs"
          maxLength={200}
        />
        <Button
          type="submit"
          size="xs"
          variant="outline"
          disabled={busy || text.trim().length < 3}
        >
          {busy ? <Loader2 className="animate-spin" /> : <Search />}
          {t("map.boundaryTools.addressSearch")}
        </Button>
      </form>
      {result && (
        <AddressResult
          result={result}
          freshCount={fresh.length}
          freshArea={freshArea}
          onAdd={add}
          onDiscard={() => setPreview(null)}
        />
      )}
    </div>
  );
}

function AddressResult({
  result,
  freshCount,
  freshArea,
  onAdd,
  onDiscard,
}: Readonly<{
  result: AddressParcels;
  freshCount: number;
  freshArea: number;
  onAdd: () => void;
  onDiscard: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  if (result.status !== "found") {
    return (
      <p className="text-xs text-muted-foreground">
        {t(`map.boundaryTools.addressStatus.${result.status}`, {
          address: result.query ?? "",
        })}
      </p>
    );
  }
  if (freshCount === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        {t("map.boundaryTools.addressAlreadyInside", {
          address: result.query ?? "",
        })}
      </p>
    );
  }
  return (
    <div className="space-y-1">
      <p className="text-xs">
        {t("map.boundaryTools.addressFound", {
          address: result.query ?? "",
          count: freshCount,
          area: num(freshArea),
        })}
        {result.matchedBy === "point" && (
          <span className="text-muted-foreground">
            {" "}
            {t("map.boundaryTools.addressByPoint")}
          </span>
        )}
      </p>
      <AlertActions>
        <Button type="button" size="xs" onClick={onAdd}>
          <Check />
          {t("map.boundaryTools.addressAdd")}
        </Button>
        <Button type="button" size="xs" variant="ghost" onClick={onDiscard}>
          <X />
          {t("map.boundaryTools.addressDiscard")}
        </Button>
      </AlertActions>
    </div>
  );
}
