// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ImportColumn } from "@shared/import-fields";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { ColumnAssignment } from "./ColumnAssignment";

const columns: ImportColumn[] = [
  { name: "Standort", hint: "text", field: "name" },
  { name: "Ort", hint: "text", field: "city" },
  { name: "Kunde", hint: "text", field: null },
];

afterEach(cleanup);

function mount(list = columns): ReturnType<typeof vi.fn> {
  const onApply = vi.fn(async () => undefined);
  renderWithProviders(
    <ColumnAssignment
      columns={list}
      overrides={{}}
      onApply={onApply}
      defaultOpen
    />,
    { api: {} },
  );
  return onApply;
}

function pick(column: string, option: RegExp | string): void {
  fireEvent.keyDown(
    screen.getByRole("combobox", { name: `Feld für Spalte ${column}` }),
    { key: "Enter" },
  );
  fireEvent.click(
    within(screen.getByRole("listbox")).getByRole("option", { name: option }),
  );
}

describe("ColumnAssignment", () => {
  it("lets an unused column take over a recognized field", async () => {
    const onApply = mount();
    pick("Kunde", "Name (statt „Standort“)");
    // The column that gives up its field says so at once.
    expect(
      screen.getByRole("combobox", { name: "Feld für Spalte Standort" })
        .textContent,
    ).toBe("Nicht verwenden");
    fireEvent.click(
      screen.getByRole("button", { name: "Zuordnung übernehmen" }),
    );
    await waitFor(() =>
      expect(onApply).toHaveBeenCalledWith({ name: "Kunde" }),
    );
  });

  it("stays reachable when every column was recognized", async () => {
    const onApply = mount(columns.slice(0, 2));
    expect(
      screen.getByRole("button", { name: "Spaltenzuordnung ändern" }),
    ).toBeTruthy();
    pick("Ort", "Name (statt „Standort“)");
    fireEvent.click(
      screen.getByRole("button", { name: "Zuordnung übernehmen" }),
    );
    await waitFor(() => expect(onApply).toHaveBeenCalledWith({ name: "Ort" }));
  });
});
