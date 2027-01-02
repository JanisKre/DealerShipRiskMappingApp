// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { click, expectToast, renderApp } from "@renderer/test/settingsFixtures";
import { MessageBubble } from "./MessageBubble";

describe("MessageBubble actions", () => {
  it("copies an answer as plain text, without the links of the app", async () => {
    const { api } = renderApp(
      <MessageBubble
        role="assistant"
        content="Am höchsten: [Autohaus Musterfeld](drm-location:s1)."
      />,
    );
    click("button", "Antwort kopieren");
    await expectToast("Antwort kopiert");
    expect(api.writeClipboardText).toHaveBeenCalledWith(
      "Am höchsten: Autohaus Musterfeld.",
    );
  });

  it("says when copying failed", async () => {
    renderApp(<MessageBubble role="assistant" content="Hallo." />, {
      api: {
        writeClipboardText: () => Promise.reject(new Error("no clipboard")),
      },
    });
    click("button", "Antwort kopieren");
    await expectToast("no clipboard");
  });

  it("offers another answer only where it is possible", () => {
    const again = vi.fn<() => void>();
    renderApp(
      <>
        <MessageBubble role="assistant" content="Erste." />
        <MessageBubble
          role="assistant"
          content="Zweite."
          latest
          onRegenerate={again}
        />
      </>,
    );
    click("button", "Antwort neu erzeugen");
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("offers nothing for a question or an unfinished answer", () => {
    renderApp(
      <>
        <MessageBubble role="user" content="Wie viele?" />
        <MessageBubble
          role="assistant"
          content="Es sind"
          pending
          onRegenerate={() => {}}
        />
      </>,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Wie viele?")).toBeTruthy();
  });
});
