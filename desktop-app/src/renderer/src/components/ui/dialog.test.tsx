// @vitest-environment jsdom
import { useState } from "react";
import { expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./dialog";

/** Opened by state, with the content always rendered, as the site detail is. */
function Harness(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Zeile</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Detail</DialogTitle>
          <DialogDescription>Text</DialogDescription>
        </DialogContent>
      </Dialog>
    </>
  );
}

it("gives the focus back to what opened it, on every opening", async () => {
  renderWithProviders(<Harness />, { api: {} });
  const row = screen.getByRole("button", { name: "Zeile" });
  for (let round = 0; round < 2; round++) {
    row.focus();
    fireEvent.click(row);
    fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(row));
  }
});

it("stays open when a toast is clicked, and closes beside it", async () => {
  renderWithProviders(
    <>
      <Harness />
      <div data-sonner-toaster="">
        <button>Rückgängig</button>
      </div>
      <p>Seite</p>
    </>,
    { api: {} },
  );
  fireEvent.click(screen.getByRole("button", { name: "Zeile" }));
  await screen.findByRole("dialog");
  // Radix listens for outside clicks, and acts on one, a task later.
  const settle = (): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, 20));
  await settle();
  const press = async (target: HTMLElement): Promise<void> => {
    fireEvent.pointerDown(target, { button: 0, pointerType: "mouse" });
    fireEvent.click(target);
    await settle();
  };
  await press(screen.getByText("Rückgängig"));
  expect(screen.queryByRole("dialog")).toBeTruthy();
  await press(screen.getByText("Seite"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
