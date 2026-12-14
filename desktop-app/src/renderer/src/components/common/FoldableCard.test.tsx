// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useFoldStore } from "@renderer/store/foldStore";
import { FoldableCard } from "./FoldableCard";

function card(
  props: Partial<React.ComponentProps<typeof FoldableCard>> = {},
): React.JSX.Element {
  return (
    <FoldableCard title="Hail source" summary="Screening" {...props}>
      <p>Provider list</p>
    </FoldableCard>
  );
}

const toggle = (): HTMLElement =>
  screen.getByRole("button", { name: "Hail source" });
const isOpen = (): boolean => toggle().getAttribute("aria-expanded") === "true";

describe("FoldableCard", () => {
  beforeEach(() => {
    cleanup();
    useFoldStore.setState({ open: {} });
  });

  it("starts folded, or open with defaultOpen", () => {
    render(card());
    expect(isOpen()).toBe(false);
    expect(screen.queryByText("Provider list")).toBeNull();
    cleanup();
    render(card({ defaultOpen: true }));
    expect(isOpen()).toBe(true);
    expect(screen.getByText("Provider list")).toBeTruthy();
  });

  it("keeps the user's fold across a remount when it has a foldId", () => {
    render(card({ defaultOpen: true, foldId: "test.hail" }));
    fireEvent.click(toggle());
    expect(isOpen()).toBe(false);
    // A tab change unmounts the card; coming back must not reopen it.
    cleanup();
    render(card({ defaultOpen: true, foldId: "test.hail" }));
    expect(isOpen()).toBe(false);
  });

  it("forgets the fold on a remount without a foldId", () => {
    render(card());
    fireEvent.click(toggle());
    expect(isOpen()).toBe(true);
    cleanup();
    render(card());
    expect(isOpen()).toBe(false);
  });

  it("opens when the default turns true after loading", () => {
    const { rerender } = render(card({ foldId: "test.model" }));
    expect(isOpen()).toBe(false);
    rerender(card({ foldId: "test.model", defaultOpen: true }));
    expect(isOpen()).toBe(true);
    // The state is resolved (the model got installed): the card stays as
    // it is, it does not fold under the user.
    rerender(card({ foldId: "test.model", defaultOpen: false }));
    expect(isOpen()).toBe(true);
  });

  it("leaves a card the user folded alone when the default turns true", () => {
    const { rerender } = render(
      card({ foldId: "test.update", defaultOpen: true }),
    );
    fireEvent.click(toggle());
    rerender(card({ foldId: "test.update", defaultOpen: false }));
    rerender(card({ foldId: "test.update", defaultOpen: true }));
    expect(isOpen()).toBe(false);
  });
});
