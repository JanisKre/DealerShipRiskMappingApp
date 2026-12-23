import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

/** Says that a model chosen in a local Ollama runs on another server. */
export function RemoteModelNotice({
  origin,
}: Readonly<{ origin: string }>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <p
      role="status"
      className="flex items-start gap-1.5 text-xs text-destructive"
    >
      <TriangleAlert className="mt-px size-3.5 shrink-0" />
      {t("settings.local.remoteModel", { host: new URL(origin).host })}
    </p>
  );
}
