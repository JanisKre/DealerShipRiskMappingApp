// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type { ProxyAuthPush } from "@shared/proxy-auth";
import {
  click,
  renderApp,
  settle,
  subscription,
  type,
  type DrmApi,
  type FakeApi,
} from "@renderer/test/settingsFixtures";
import { ProxyAuthDialog } from "./ProxyAuthDialog";

const PROMPT: ProxyAuthPush = {
  type: "open",
  id: "11111111-1111-4111-8111-111111111111",
  host: "proxy.corp.example",
  port: 8080,
  realm: "",
  scheme: "basic",
  retry: false,
};

async function prompt(
  answerProxyAuth: DrmApi["answerProxyAuth"],
): Promise<FakeApi> {
  const pushes = subscription<ProxyAuthPush>();
  const { api } = renderApp(<ProxyAuthDialog />, {
    api: { onProxyAuth: pushes.method, answerProxyAuth },
  });
  await pushes.emit(PROMPT);
  return api;
}

describe("ProxyAuthDialog, leaving the prompt", () => {
  it("counts Escape as a refusal", async () => {
    const api = await prompt(async () => ({ ok: true }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await settle();
    expect(api.answerProxyAuth).toHaveBeenCalledWith({
      id: PROMPT.id,
      answer: null,
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes when the answer got lost, and never logs the password", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await prompt(({ answer }) =>
      Promise.reject(new TypeError(`refused ${answer?.password}`)),
    );
    type(screen.getByLabelText("Benutzername"), "tester");
    type(screen.getByLabelText("Passwort"), "test-password");
    click("button", "Anmelden");
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(log.mock.calls.flat().join(" ")).toMatch(/TypeError$/);
    expect(log.mock.calls.flat().join(" ")).not.toContain("test-password");
  });
});
