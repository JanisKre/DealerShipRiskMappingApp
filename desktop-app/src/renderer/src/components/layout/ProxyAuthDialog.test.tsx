// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ProxyAuthPush } from "@shared/proxy-auth";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { ProxyAuthDialog } from "./ProxyAuthDialog";

const ID = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";

function mount(): ReturnType<typeof renderWithProviders> & {
  send: (p: ProxyAuthPush) => void;
} {
  let push: (p: ProxyAuthPush) => void = () => undefined;
  const result = renderWithProviders(<ProxyAuthDialog />, {
    api: {
      onProxyAuth: (listener: (p: ProxyAuthPush) => void) => {
        push = listener;
        return () => undefined;
      },
      answerProxyAuth: async () => ({ ok: true }),
    } as never,
  });
  const send = (p: ProxyAuthPush): void => act(() => push(p));
  return { ...result, send };
}

const open = (id = ID, extra: Partial<ProxyAuthPush> = {}): ProxyAuthPush =>
  ({
    type: "open",
    id,
    host: "proxy.corp.example",
    port: 8080,
    realm: "Corp",
    scheme: "basic",
    retry: false,
    ...extra,
  }) as ProxyAuthPush;

describe("ProxyAuthDialog", () => {
  it("asks for user and password and answers once", async () => {
    const { api, send } = mount();
    expect(screen.queryByRole("dialog")).toBeNull();
    send(open());
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText(/proxy\.corp\.example:8080/)).toBeTruthy();
    expect(screen.getByText("Bereich: Corp")).toBeTruthy();

    const submit = screen.getByRole("button", { name: "Anmelden" });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Benutzername"), {
      target: { value: " jk " },
    });
    fireEvent.change(screen.getByLabelText("Passwort"), {
      target: { value: "pw" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(submit);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.answerProxyAuth).toHaveBeenCalledTimes(1);
    expect(api.answerProxyAuth).toHaveBeenCalledWith({
      id: ID,
      answer: { username: "jk", password: "pw", remember: true },
    });
  });

  it("refuses with Abbrechen", async () => {
    const { api, send } = mount();
    send(open());
    fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.answerProxyAuth).toHaveBeenCalledWith({ id: ID, answer: null });
  });

  it("closes a prompt the main process ended and shows the next one", () => {
    const { api, send } = mount();
    send(open(ID));
    send(open(OTHER, { host: "second.corp.example", retry: true }));
    expect(screen.getByText(/proxy\.corp\.example:8080/)).toBeTruthy();
    send({ type: "close", id: ID });
    expect(screen.getByText(/second\.corp\.example:8080/)).toBeTruthy();
    expect(screen.getByText(/hat die letzte Anmeldung abgelehnt/)).toBeTruthy();
    expect(api.answerProxyAuth).not.toHaveBeenCalled();
  });

  it("ignores a push that does not match the schema", () => {
    const { send } = mount();
    send({ type: "open", id: "not-a-uuid" } as never);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
