// @vitest-environment jsdom
import { act, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { AiWaiting } from "./AiWaiting";

describe("AiWaiting", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("counts the seconds and explains a long wait", () => {
    renderWithProviders(<AiWaiting />);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Wartet auf die Antwort.");
    act(() => void vi.advanceTimersByTime(5_000));
    expect(screen.getByText(/5 s/)).toBeTruthy();
    // The seconds are not part of what is announced.
    expect(status.textContent).toBe("Wartet auf die Antwort.");
    act(() => void vi.advanceTimersByTime(20_000));
    expect(status.textContent).toMatch(/brauchen oft länger/);
  });

  it("says that the model is thinking", () => {
    renderWithProviders(<AiWaiting thinking />);
    expect(screen.getByRole("status").textContent).toBe(
      "Das Modell denkt nach.",
    );
  });
});
