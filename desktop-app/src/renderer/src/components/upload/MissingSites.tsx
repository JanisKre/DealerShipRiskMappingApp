import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AnalyzedDealership } from "@shared/types";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { Button } from "@renderer/components/ui/button";
import { Checkbox } from "@renderer/components/ui/checkbox";
import { Label } from "@renderer/components/ui/label";

/** Sites listed at first; more on demand. */
const PAGE = 50;

/**
 * Renewal preview: portfolio sites the file does not name. They may have
 * left the book, or the file is only a part of it, so nothing is ticked:
 * they stay unless the user marks them for removal (confirmed later).
 */
export function MissingSites({
  sites,
  departed,
  onChange,
}: Readonly<{
  sites: AnalyzedDealership[];
  /** Ids ticked for removal. */
  departed: ReadonlySet<string>;
  onChange: (departed: ReadonlySet<string>) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [limit, setLimit] = useState(PAGE);

  function toggle(id: string, on: boolean): void {
    const next = new Set(departed);
    if (on) next.add(id);
    else next.delete(id);
    onChange(next);
  }

  return (
    <Disclosure
      defaultOpen
      title={t("workflow.renewal.missingTitle", { count: sites.length })}
      contentClassName="space-y-2"
    >
      <p className="text-xs text-muted-foreground">
        {t("workflow.renewal.missingHint")}
      </p>
      <ul className="space-y-1.5">
        {sites.slice(0, limit).map((d) => (
          <li key={d.id} className="flex items-start gap-2">
            <Checkbox
              id={`renewal-missing-${d.id}`}
              checked={departed.has(d.id)}
              onCheckedChange={(v) => toggle(d.id, v === true)}
              aria-label={t("workflow.renewal.missingRemove", { name: d.name })}
            />
            <Label
              htmlFor={`renewal-missing-${d.id}`}
              className="block min-w-0 text-sm leading-snug font-normal"
            >
              <span className="block break-words">{d.name}</span>
              <span className="block break-words text-xs text-muted-foreground">
                {d.address ?? t("importPreview.noAddress")}
              </span>
            </Label>
          </li>
        ))}
      </ul>
      {sites.length > limit && (
        <Button
          variant="ghost"
          size="sm"
          className="w-full"
          onClick={() => setLimit((n) => n + PAGE)}
        >
          {t("importPreview.showMore", {
            count: Math.min(PAGE, sites.length - limit),
          })}
        </Button>
      )}
    </Disclosure>
  );
}
