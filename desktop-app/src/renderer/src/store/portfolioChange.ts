import { useAppStore } from "./appStore";
import { portfolioGeneration } from "./app/runtime";

/**
 * Runs `listener` whenever another portfolio takes the place of the open one
 * (switch, new, opened file, delete). For stores next to `appStore` that
 * hold something about the open portfolio. The first save of a new portfolio
 * gives it an id but is no change.
 */
export function onPortfolioChange(listener: () => void): void {
  let seen = portfolioGeneration();
  useAppStore.subscribe(() => {
    if (portfolioGeneration() === seen) return;
    seen = portfolioGeneration();
    listener();
  });
}
