// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import {
  click,
  expectToast,
  renderCard,
  settle,
  unfold,
  type DrmApi,
} from "@renderer/test/settingsFixtures";
import { BackupCard } from "./BackupCard";

beforeEach(() => unfold("settings.backup"));

describe("BackupCard, when something goes wrong", () => {
  const fail = (): Promise<never> => Promise.reject(new Error("disk full"));

  it.each<[string, Partial<DrmApi>]>([
    ["Backup erstellen", { createBackup: fail }],
    ["Wiederherstellen", { restoreBackup: fail }],
    ["Leeren", { clearGeocodingCache: fail }],
  ])("names the reason and can be tried again: %s", async (name, api) => {
    renderCard(() => <BackupCard />, { api });
    await settle();
    click("button", name);
    await expectToast("disk full");
    expect(screen.getByRole("button", { name })).toHaveProperty(
      "disabled",
      false,
    );
  });
});
