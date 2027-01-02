// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { click, renderApp, unfold } from "@renderer/test/settingsFixtures";
import {
  DEFAULT_DETECTION_DISPLAY,
  type DetectionDisplay,
} from "@renderer/lib/detectionDisplay";
import { useMapStore } from "@renderer/store/mapStore";
import { DetectionDisplayCard } from "./DetectionDisplayCard";

const display = (): DetectionDisplay => useMapStore.getState().detectionDisplay;
const enabled = (role: string, name: string): boolean =>
  !screen.getByRole<HTMLButtonElement>(role, { name }).disabled;

beforeEach(() => unfold("settings.detectionDisplay"));

describe("DetectionDisplayCard", () => {
  it("changes how vehicles look on the map", () => {
    renderApp(<DetectionDisplayCard />);
    click("radio", "Groß");
    click("radio", "Box + Punkt");
    click("radio", "Grün");
    click("switch", "Box füllen");
    click("switch", "Nur beim ausgewählten Standort");
    expect(display()).toEqual({
      shape: "boxAndDot",
      color: "green",
      dotSize: "large",
      boxFill: false,
      onlySelected: true,
    });
  });

  it("offers only what the chosen shape has", () => {
    renderApp(<DetectionDisplayCard />);
    expect(enabled("radio", "Groß")).toBe(true);
    expect(enabled("switch", "Box füllen")).toBe(false);
    click("radio", "Box");
    expect(enabled("radio", "Groß")).toBe(false);
    expect(enabled("switch", "Box füllen")).toBe(true);
  });

  it("explains the colours by confidence", () => {
    renderApp(<DetectionDisplayCard />);
    expect(screen.queryByText(/^Grün ab/)).toBeNull();
    click("radio", "Nach Sicherheit");
    expect(screen.getByText(/^Grün ab \d+ %, Gelb ab \d+ %/)).toBeTruthy();
  });

  it("keeps the active choice when it is clicked again", () => {
    renderApp(<DetectionDisplayCard />);
    click("radio", "Punkt");
    expect(display().shape).toBe("dot");
  });

  it("returns to the standard look", () => {
    renderApp(<DetectionDisplayCard />);
    expect(enabled("button", "Standard")).toBe(false);
    click("radio", "Box");
    click("button", "Standard");
    expect(display()).toEqual(DEFAULT_DETECTION_DISPLAY);
  });
});
