// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { MessageBubble } from "./MessageBubble";

const ANSWER = "Die Standorte kommen auf 7.777 €.";

describe("MessageBubble number check", () => {
  it("names figures the app's data does not contain", () => {
    renderWithProviders(
      <MessageBubble
        role="assistant"
        content={ANSWER}
        numberCheck={{ basis: "data", unsupported: ["7.777"] }}
      />,
    );
    expect(
      screen.getByText(/stehen nicht in den Daten.*: 7\.777\./),
    ).toBeTruthy();
  });

  it("says against what a computed answer was checked", () => {
    renderWithProviders(
      <MessageBubble
        role="assistant"
        content={ANSWER}
        numberCheck={{ basis: "result", unsupported: [] }}
      />,
    );
    expect(
      screen.getByText(
        "Alle Zahlen der Antwort sind durch das berechnete Ergebnis gedeckt.",
      ),
    ).toBeTruthy();
  });

  it("claims no check for an answer without one or while it streams", () => {
    renderWithProviders(<MessageBubble role="assistant" content="Hallo." />);
    renderWithProviders(
      <MessageBubble
        role="assistant"
        content={ANSWER}
        pending
        numberCheck={{ basis: "data", unsupported: ["7.777"] }}
      />,
    );
    expect(screen.queryByText(/Zahlen/)).toBeNull();
  });
});
