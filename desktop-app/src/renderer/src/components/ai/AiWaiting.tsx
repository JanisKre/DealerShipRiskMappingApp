import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

/** After this long the line says that long waits are normal. */
const LONG_WAIT_S = 20;

/**
 * One line while an AI request runs: what is known about its state and for
 * how long. Mounted with the request, so the seconds start at zero. Only
 * the state is announced to screen readers, not every second.
 */
export function AiWaiting({
  thinking = false,
}: Readonly<{ thinking?: boolean }>): React.JSX.Element {
  const { t } = useTranslation();
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const startedAt = Date.now();
    const timer = setInterval(
      () => setSeconds(Math.floor((Date.now() - startedAt) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="text-xs text-muted-foreground">
      <span role="status">
        {t(thinking ? "ai.waiting.thinking" : "ai.waiting.waiting")}
        {seconds >= LONG_WAIT_S && ` ${t("ai.waiting.long")}`}
      </span>
      {seconds > 0 && (
        <span aria-hidden="true" className="tabular-nums">
          {" "}
          · {t("ai.waiting.seconds", { seconds })}
        </span>
      )}
    </span>
  );
}
