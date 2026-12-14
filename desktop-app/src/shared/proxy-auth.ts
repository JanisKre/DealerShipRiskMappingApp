import { z } from "zod";

/**
 * Credential prompt for a proxy that asks for a user name and password
 * (Basic, Digest; docs/admin-guide.md, "Network, proxy and TLS
 * inspection"). The main process pushes the challenge to the app window
 * (`proxy:authRequest`); the window answers once over
 * `proxy:authAnswer`. The password only passes through to Chromium's
 * callback: it is never stored on disk, logged or sent anywhere else.
 */

/** How long a prompt waits for the user before the challenge is refused. */
export const PROXY_AUTH_TIMEOUT_MS = 2 * 60_000;

/**
 * Start of the message of a request that failed because a proxy asked for
 * a sign-in it did not get (main `ProxyAuthError`); the window shows a
 * translated reason instead (`common.proxyAuthMissing`).
 */
export const PROXY_AUTH_MISSING = "PROXY_AUTH_MISSING";

export const PROXY_AUTH_USERNAME_MAX = 256;
export const PROXY_AUTH_PASSWORD_MAX = 1_024;

/** Main → renderer: open a prompt, or close one that ended without an answer. */
export const ProxyAuthPushSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("open"),
    id: z.string().uuid(),
    host: z.string().min(1).max(255),
    port: z.number().int().min(0).max(65_535),
    /** The proxy's own text for the protected area; may be empty. */
    realm: z.string().max(200),
    scheme: z.string().max(40),
    /** The same proxy asked again right after an answer (wrong password). */
    retry: z.boolean(),
  }),
  z.object({ type: z.literal("close"), id: z.string().uuid() }),
]);
export type ProxyAuthPush = z.infer<typeof ProxyAuthPushSchema>;

/** Renderer → main: the user's answer; null when they cancelled. */
export const ProxyAuthAnswerSchema = z.object({
  id: z.string().uuid(),
  answer: z
    .object({
      username: z.string().min(1).max(PROXY_AUTH_USERNAME_MAX),
      password: z.string().max(PROXY_AUTH_PASSWORD_MAX),
      /** Keep the answer in memory for this proxy until the app quits. */
      remember: z.boolean(),
    })
    .strict()
    .nullable(),
});
export type ProxyAuthAnswer = z.infer<typeof ProxyAuthAnswerSchema>;
