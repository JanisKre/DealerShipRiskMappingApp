import type { ReactNode } from "react";
import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@renderer/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@renderer/components/ui/popover";

/**
 * ⓘ button next to a tile title or field label. With `topic` it answers
 * "what does this show, how is it calculated, what are the limits?" from
 * `dashboard.info.<topic>.*`; with `text` it shows that one explanation.
 */
export function TileInfo({
  topic,
  text,
  label,
  values,
  align = "start",
  children,
}: Readonly<{
  topic?: string;
  /** A single explanation instead of the what/how/limits sections. */
  text?: string;
  /** What the ⓘ explains (tile title, field label): names the button. */
  label?: string;
  /** Interpolation values (thresholds, radius, …) for the info texts. */
  values?: Record<string, string | number>;
  align?: "start" | "center" | "end";
  /** Free content instead of `topic` or `text`. */
  children?: ReactNode;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const sections = ["what", "how", "limits"] as const;
  const name = label
    ? t("dashboard.info.labelFor", { label })
    : t("dashboard.info.label");
  return (
    <Popover>
      <PopoverTrigger asChild>
        {/* No tooltip: the popover itself is the explanation. The negative
            margin keeps a title row as high as its text. */}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="-my-1.5 rounded-full text-muted-foreground"
          aria-label={name}
          onClick={(event) => event.stopPropagation()}
        >
          <Info />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align={align}
        collisionPadding={8}
        className="w-80 space-y-2 p-3 text-xs leading-relaxed"
      >
        {children ??
          (text != null ? (
            <p>{text}</p>
          ) : (
            sections.map((section) => (
              <div key={section}>
                <div className="font-semibold">
                  {t(`dashboard.info.${section}`)}
                </div>
                <p className="text-muted-foreground">
                  {t(`dashboard.info.${topic}.${section}`, values ?? {})}
                </p>
              </div>
            ))
          ))}
      </PopoverContent>
    </Popover>
  );
}
