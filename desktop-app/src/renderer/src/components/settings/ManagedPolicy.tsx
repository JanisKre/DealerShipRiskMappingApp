import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ManagedPolicy, PolicyStatus } from "@shared/policy";
import { Lock } from "lucide-react";
import { Alert, AlertDescription } from "@renderer/components/ui/alert";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";

/**
 * The machine-wide policy set by IT (docs/admin-guide.md). It is read once
 * by the main process at start-up and never changes while the app runs, so
 * one request serves every settings card.
 */
let request: Promise<PolicyStatus | null> | null = null;

function loadPolicyStatus(): Promise<PolicyStatus | null> {
  request ??= window.api.getPolicy().catch(() => {
    request = null;
    return null;
  });
  return request;
}

/** What the main process found at start-up; null while loading. */
export function useManagedPolicyStatus(): PolicyStatus | null {
  const [status, setStatus] = useState<PolicyStatus | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadPolicyStatus().then((next) => {
      if (!cancelled) setStatus(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return status;
}

/** One object, so effects that depend on the policy do not re-run. */
const NO_POLICY: ManagedPolicy = {};

/** The applied policy; `{}` while loading or when there is none. */
export function useManagedPolicy(): ManagedPolicy {
  return useManagedPolicyStatus()?.policy ?? NO_POLICY;
}

/**
 * A policy file that exists but was ignored (unreadable, invalid, untrusted
 * owner). The app then runs without any of its restrictions (fail-open, see
 * docs/admin-guide.md), so the user and IT must be able to see it.
 */
export function PolicyInvalidNotice(): React.JSX.Element | null {
  const { t } = useTranslation();
  const status = useManagedPolicyStatus();
  if (status?.state !== "invalid") return null;
  return (
    <Alert variant="warning">
      <AlertDescription className="break-words">
        {t("settings.managed.policyInvalid", {
          path: status.path,
          problem: status.problem ?? "–",
        })}
      </AlertDescription>
    </Alert>
  );
}

/**
 * A control the policy fixed: shown disabled (by the caller) with the
 * reason in a tooltip. A disabled control gets no pointer events, so the
 * tooltip hangs on a wrapper; screen readers get the reason as text.
 * Unlocked, the children render as they are.
 */
export function ManagedLock({
  locked,
  children,
}: Readonly<{
  locked: boolean;
  children: React.ReactNode;
}>): React.JSX.Element {
  const { t } = useTranslation();
  if (!locked) return <>{children}</>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex w-fit items-center">
          {children}
          <span className="sr-only">{t("settings.managed.locked")}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{t("settings.managed.locked")}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Top of the AI tab: what IT allows for AI on this computer. The settings
 * stay editable; a request the policy forbids is refused in the main
 * process with a message that says so.
 */
export function AiPolicyNotice(): React.JSX.Element | null {
  const { t } = useTranslation();
  const ai = useManagedPolicy().ai;
  if (!ai) return null;
  const text =
    ai.mode === "off"
      ? t("settings.managed.aiOff")
      : ai.mode === "local-only"
        ? t("settings.managed.aiLocalOnly")
        : t("settings.managed.aiAllowedHosts", {
            hosts: (ai.allowedHosts ?? []).join(", ") || "–",
          });
  return (
    <Alert icon={Lock}>
      <AlertDescription>{text}</AlertDescription>
    </Alert>
  );
}
