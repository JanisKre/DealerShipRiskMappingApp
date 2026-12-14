// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type { Settings } from "@shared/types";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { ScreeningBudgetRows } from "./ScreeningBudgetRows";

// The policy is read once per page load (module cache): one cap for the file.
const policyApi = {
  getPolicy: async () => ({
    policy: { screeningRun: { maxConsecutiveFailures: 2 } },
  }),
};

function mount(
  budget: Settings["screeningBudget"] = undefined,
): ReturnType<typeof vi.fn> {
  const onUpdate = vi.fn(async () => undefined);
  renderWithProviders(
    <ScreeningBudgetRows
      settings={{ screeningBudget: budget }}
      onUpdate={onUpdate}
    />,
    { api: policyApi as never },
  );
  fireEvent.click(screen.getByRole("button", { name: /Grenzen für die KI/ }));
  return onUpdate;
}

const field = (name: RegExp): HTMLInputElement =>
  screen.getByRole("textbox", { name }) as HTMLInputElement;

describe("ScreeningBudgetRows", () => {
  it("shows the defaults and saves a changed value on blur", () => {
    const onUpdate = mount();
    expect(field(/KI-Anfragen je Lauf/).value).toBe("50");
    expect(field(/Luftbilder je Lauf/).value).toBe("50");
    fireEvent.change(field(/KI-Anfragen je Lauf/), {
      target: { value: "120" },
    });
    fireEvent.blur(field(/KI-Anfragen je Lauf/));
    expect(onUpdate).toHaveBeenCalledWith({
      screeningBudget: { maxAiCalls: 120 },
    });
  });

  it("refuses a value out of range with a message at the field", () => {
    const onUpdate = mount();
    fireEvent.change(field(/Luftbilder je Lauf/), {
      target: { value: "501" },
    });
    fireEvent.keyDown(field(/Luftbilder je Lauf/), { key: "Enter" });
    // As in the parameter editor: the stored value comes back, with a
    // message that names what was typed (D41).
    expect(screen.getByRole("alert").textContent).toBe(
      "„501“ ist nicht erlaubt, erlaubt ist eine ganze Zahl von 1 bis 500. Das Feld zeigt wieder den bisherigen Wert 50.",
    );
    expect(field(/Luftbilder je Lauf/).value).toBe("50");
    expect(onUpdate).not.toHaveBeenCalled();
    // Typing again clears the message.
    fireEvent.change(field(/Luftbilder je Lauf/), { target: { value: "40" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("returns to the default when the field is emptied", () => {
    const onUpdate = mount({ maxAiCalls: 10, maxImages: 20 });
    fireEvent.change(field(/KI-Anfragen je Lauf/), { target: { value: "" } });
    fireEvent.blur(field(/KI-Anfragen je Lauf/));
    expect(onUpdate).toHaveBeenCalledWith({
      screeningBudget: { maxImages: 20 },
    });
  });

  it("names the policy's cap under the field it lowers", async () => {
    mount({ maxConsecutiveFailures: 5 });
    expect(
      await screen.findByText(
        "Deine IT begrenzt diesen Wert auf 2; der Lauf nimmt den kleineren Wert.",
      ),
    ).toBeTruthy();
    // The user's own value stays visible; the run takes the lower one.
    expect(field(/Abbruch nach Fehlern in Folge/).value).toBe("5");
    expect(screen.getByText(/2 Fehler in Folge/)).toBeTruthy();
  });
});
