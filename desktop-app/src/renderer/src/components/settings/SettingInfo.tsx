import { useTranslation } from "react-i18next";
import { ExternalLink } from "lucide-react";
import { docsUrl } from "@shared/constants";
import { TileInfo } from "@renderer/components/dashboard/TileInfo";
import { Button } from "@renderer/components/ui/button";

const SECTIONS = ["what", "when", "limits"] as const;

/**
 * ⓘ next to a settings card title: what the setting is, when to change it
 * and its limits (`settings.info.<topic>.*`), plus a link to the matching
 * page of the website documentation. The second layer after the card's
 * one-line description; the website is the third.
 */
export function SettingInfo({
  topic,
  label,
  doc,
}: Readonly<{
  topic: string;
  /** The card title: names the ⓘ button. */
  label: string;
  /** Docs slug with optional anchor, e.g. `settings#mcp`. */
  doc: string;
}>): React.JSX.Element {
  const { t, i18n } = useTranslation();
  return (
    <TileInfo label={label}>
      {SECTIONS.filter((s) => i18n.exists(`settings.info.${topic}.${s}`)).map(
        (section) => (
          <div key={section}>
            <div className="font-semibold">{t(`settings.info.${section}`)}</div>
            <p className="text-muted-foreground">
              {t(`settings.info.${topic}.${section}`)}
            </p>
          </div>
        ),
      )}
      <Button variant="link" size="xs" className="px-0" asChild>
        <a href={docsUrl(doc, i18n.language)} target="_blank" rel="noreferrer">
          {t("settings.info.more")}
          <ExternalLink />
        </a>
      </Button>
    </TileInfo>
  );
}
