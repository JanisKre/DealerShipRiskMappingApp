// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { loadRuntime } from "./runtime";
import type { CountMessage, CountRequest } from "./worker";

vi.mock("./runtime", () => ({ loadRuntime: vi.fn() }));

class FakeWorker {
  static last: FakeWorker | null = null;
  onmessage: ((event: { data: CountMessage }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  requests: CountRequest[] = [];
  terminate = vi.fn();
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(request: CountRequest): void {
    this.requests.push(request);
  }
  send(data: CountMessage): void {
    act(() => this.onmessage?.({ data }));
  }
}

const car = {
  cx: 100,
  cy: 50,
  w: 20,
  h: 46,
  angle: 0,
  score: 0.9,
  classId: 0,
  classLabel: "car" as const,
};

const button = (name: string): HTMLButtonElement =>
  screen.getByRole("button", { name });

let bitmaps: (() => Promise<unknown>)[];

beforeEach(() => {
  bitmaps = [];
  FakeWorker.last = null;
  vi.mocked(loadRuntime)
    .mockReset()
    .mockResolvedValue(new Blob(["runtime"]));
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ blob: async () => new Blob(["sample"]) })),
  );
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(
      () => bitmaps.shift()?.() ?? Promise.resolve({ width: 640, height: 320 }),
    ),
  );
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      constructor(
        readonly width: number,
        readonly height: number,
      ) {}
      getContext(): unknown {
        return {
          fillRect: () => undefined,
          drawImage: () => undefined,
          getImageData: (_x: number, _y: number, w: number, h: number) => ({
            data: new Uint8ClampedArray(w * h * 4),
          }),
        };
      }
    },
  );
  URL.createObjectURL = vi.fn(() => "blob:picture");
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Clicks the button and waits until the request is with the worker. */
async function count(): Promise<void> {
  await act(async () => {
    fireEvent.click(button("Count vehicles"));
  });
}

async function open(): Promise<void> {
  render(<App />);
  await screen.findByRole("button", { name: "Count vehicles" });
}

describe("vehicle counter page (browser demo)", () => {
  it("counts the example and draws one box per vehicle", async () => {
    await open();
    await count();
    const worker = FakeWorker.last!;
    expect(worker.requests[0].image).toMatchObject({ width: 640, height: 320 });
    worker.send({ type: "download", loaded: 20e6, total: 39e6 });
    expect(screen.getByRole("status").textContent).toContain("20 of 39 MB");
    worker.send({
      type: "done",
      vehicles: [car, { ...car, cx: 200 }],
    });
    expect(screen.getByText("2")).toBeTruthy();
    expect(document.querySelectorAll("polygon")).toHaveLength(2);
  });

  it("maps the boxes back to an image that was enlarged for the model", async () => {
    await open();
    fireEvent.change(screen.getByLabelText(/^Scale/), {
      target: { value: "20" },
    });
    await count();
    expect(FakeWorker.last!.requests[0].image.width).toBe(1280);
    FakeWorker.last!.send({ type: "done", vehicles: [car] });
    const xs = document
      .querySelector("polygon")!
      .getAttribute("points")!
      .split(" ")
      .map((p) => Number(p.split(",")[0]));
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([45, 55]);
  });

  it("does not count while another image is being opened", async () => {
    await open();
    let finish = (_: unknown): void => undefined;
    bitmaps.push(() => new Promise((resolve) => (finish = resolve)));
    fireEvent.change(screen.getByLabelText("Choose an aerial image"), {
      target: { files: [new File(["x"], "lot.png")] },
    });
    expect(screen.queryByRole("button", { name: "Count vehicles" })).toBeNull();
    await act(async () => finish({ width: 1920, height: 1920 }));
    await count();
    expect(FakeWorker.last!.requests[0].image.width).toBe(1920);
  });

  it("refuses a wrong scale and an area that is too large", async () => {
    await open();
    const scale = screen.getByLabelText(/^Scale/);
    fireEvent.change(scale, { target: { value: "300" } });
    expect(button("Count vehicles").disabled).toBe(true);
    expect(screen.getByText(/Enter a number from 5 to 25/)).toBeTruthy();
    bitmaps.push(() => Promise.resolve({ width: 6000, height: 4000 }));
    fireEvent.change(scale, { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Choose an aerial image"), {
      target: { files: [new File(["x"], "town.png")] },
    });
    expect(await screen.findByText(/Crop it to at most 256/)).toBeTruthy();
    expect(button("Count vehicles").disabled).toBe(true);
  });

  it("says when a file cannot be read and when the model does not load", async () => {
    await open();
    await count();
    FakeWorker.last!.send({
      type: "error",
      step: "model",
      message: "Hugging Face answered 503",
    });
    expect(screen.getByText("The model could not be loaded")).toBeTruthy();
    bitmaps.push(() => Promise.reject(new Error("no image")));
    fireEvent.change(screen.getByLabelText("Choose an aerial image"), {
      target: { files: [new File(["x"], "notes.txt")] },
    });
    expect(
      await screen.findByText("This file could not be opened"),
    ).toBeTruthy();
  });

  it("stops the worker on cancel and starts a new one afterwards", async () => {
    await open();
    await count();
    const first = FakeWorker.last!;
    fireEvent.click(button("Cancel"));
    expect(first.terminate).toHaveBeenCalled();
    await count();
    expect(FakeWorker.last).not.toBe(first);
  });

  it("gives the worker the runtime, which the page itself downloads", async () => {
    await open();
    await count();
    expect(FakeWorker.last!.requests[0].runtime).toBeInstanceOf(Blob);
  });

  it("starts over after a failed runtime download", async () => {
    await open();
    vi.mocked(loadRuntime).mockRejectedValueOnce(
      new Error("Hugging Face answered 401"),
    );
    await count();
    expect(screen.getByText("The model could not be loaded")).toBeTruthy();
    expect(screen.getByText(/answered 401\. Try again/)).toBeTruthy();
    const first = FakeWorker.last!;
    expect(first.terminate).toHaveBeenCalled();
    await count();
    expect(FakeWorker.last).not.toBe(first);
    expect(FakeWorker.last!.requests).toHaveLength(1);
  });

  it("sends nothing to the worker when cancelled during the download", async () => {
    await open();
    let finish = (_: Blob): void => undefined;
    vi.mocked(loadRuntime).mockReturnValueOnce(
      new Promise((resolve) => (finish = resolve)),
    );
    await count();
    fireEvent.click(button("Cancel"));
    await act(async () => finish(new Blob(["runtime"])));
    expect(FakeWorker.last!.requests).toHaveLength(0);
    expect(button("Count vehicles").disabled).toBe(false);
  });
});
