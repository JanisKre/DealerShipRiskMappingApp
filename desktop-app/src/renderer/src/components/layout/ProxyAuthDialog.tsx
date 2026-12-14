import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  PROXY_AUTH_PASSWORD_MAX,
  PROXY_AUTH_USERNAME_MAX,
  ProxyAuthPushSchema,
  type ProxyAuthPush,
} from "@shared/proxy-auth";
import { Alert, AlertDescription } from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import { Checkbox } from "@renderer/components/ui/checkbox";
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

type Prompt = Extract<ProxyAuthPush, { type: "open" }>;

/**
 * Asks for proxy credentials when a proxy wants a user name and password
 * (Basic, Digest). The main process sends the challenge to the app window,
 * also when it is in the background, and answers Chromium once: with this
 * answer, with a refusal on "Abbrechen", or after its time-out or when
 * every request that asked has ended (then it closes the prompt here).
 * The password lives in this component's state until the
 * answer is sent; "remember" keeps it in the main process's memory until
 * the app quits, never on disk.
 */
export function ProxyAuthDialog(): React.JSX.Element | null {
  const [queue, setQueue] = useState<Prompt[]>([]);

  useEffect(
    () =>
      window.api.onProxyAuth((raw) => {
        const push = ProxyAuthPushSchema.safeParse(raw);
        if (!push.success) return;
        const data = push.data;
        if (data.type === "open") setQueue((q) => [...q, data]);
        else setQueue((q) => q.filter((p) => p.id !== data.id));
      }),
    [],
  );

  const prompt = queue[0];
  if (!prompt) return null;
  return (
    <ProxyAuthPrompt
      // A fresh form (and an empty password field) for every prompt.
      key={prompt.id}
      prompt={prompt}
      onDone={() => setQueue((q) => q.filter((p) => p.id !== prompt.id))}
    />
  );
}

function ProxyAuthPrompt({
  prompt,
  onDone,
}: Readonly<{ prompt: Prompt; onDone: () => void }>): React.JSX.Element {
  const { t } = useTranslation();
  const ids = useId();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [sending, setSending] = useState(false);

  function send(
    answer: {
      username: string;
      password: string;
      remember: boolean;
    } | null,
  ): void {
    if (sending) return;
    setSending(true);
    void window.api
      .answerProxyAuth({ id: prompt.id, answer })
      .catch((error: unknown) => {
        // Never the answer itself: it may hold the password.
        console.error(
          "Answering the proxy prompt failed:",
          error instanceof Error ? error.name : "error",
        );
      })
      .finally(() => {
        setPassword("");
        onDone();
      });
  }

  const name = username.trim();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) send(null);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (name) send({ username: name, password, remember });
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("proxyAuth.title")}</DialogTitle>
            <DialogDescription>
              {t("proxyAuth.description", {
                host: prompt.host,
                port: prompt.port,
              })}
            </DialogDescription>
          </DialogHeader>
          {prompt.retry && (
            <Alert variant="warning">
              <AlertDescription>{t("proxyAuth.retry")}</AlertDescription>
            </Alert>
          )}
          {prompt.realm && (
            <p className="text-sm text-muted-foreground">
              {t("proxyAuth.realm", { realm: prompt.realm })}
            </p>
          )}
          <div className="space-y-1">
            <Label htmlFor={`${ids}-user`}>{t("proxyAuth.username")}</Label>
            <Input
              id={`${ids}-user`}
              autoFocus
              autoComplete="username"
              maxLength={PROXY_AUTH_USERNAME_MAX}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${ids}-password`}>{t("proxyAuth.password")}</Label>
            <Input
              id={`${ids}-password`}
              type="password"
              autoComplete="current-password"
              maxLength={PROXY_AUTH_PASSWORD_MAX}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox
              className="mt-0.5"
              checked={remember}
              onCheckedChange={(v) => setRemember(v === true)}
            />
            <span>
              {t("proxyAuth.remember")}
              <span className="block text-xs text-muted-foreground">
                {t("proxyAuth.rememberHint")}
              </span>
            </span>
          </label>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={sending}
              onClick={() => send(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={sending || !name}>
              {t("proxyAuth.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
