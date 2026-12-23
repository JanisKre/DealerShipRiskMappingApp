import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
} from "react";
import { ImageUp } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import { Progress } from "@renderer/components/ui/progress";
import { boxCorners } from "../main/services/imagery/detection/yolo";
import {
  MAX_SCALE_CM,
  MAX_SIDE_PX,
  MIN_SCALE_CM,
  parseScale,
  planImage,
  suspiciousLength,
} from "./count";
import { MANIFEST, MODEL_PAGE, SOURCE_PAGE } from "./model";
import { loadRuntime } from "./runtime";
import type { CountMessage, CountRequest } from "./worker";

interface Picture {
  url: string;
  bitmap: ImageBitmap;
  sample: boolean;
}

interface Result {
  /** Corner points in the original image's pixels, one SVG string per vehicle. */
  boxes: string[];
  medianLengthM: number | null;
}

type State =
  | { step: "ready" }
  | { step: "busy"; label: string; percent: number | null }
  | { step: "done"; result: Result }
  | { step: "failed"; title: string; detail: string };

const SAMPLE = "./sample.jpg";
const SAMPLE_SCALE = "10";
const MAX_SIDE_M = Math.round(MAX_SIDE_PX * MANIFEST.gsdM);

/** The picture at the model's scale, on grey where it is transparent. */
function resample(
  bitmap: ImageBitmap,
  width: number,
  height: number,
): Uint8ClampedArray<ArrayBuffer> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("this browser offers no canvas");
  context.fillStyle = "rgb(114 114 114)";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, width, height);
  return context.getImageData(0, 0, width, height).data;
}

function busyState(message: CountMessage, file = "model"): State | null {
  switch (message.type) {
    case "download": {
      const mb = (n: number): string => (n / 1e6).toFixed(0);
      return {
        step: "busy",
        label: message.total
          ? `Downloading the ${file}: ${mb(message.loaded)} of ${mb(message.total)} MB`
          : `Downloading the ${file}: ${mb(message.loaded)} MB`,
        percent: message.total ? (100 * message.loaded) / message.total : null,
      };
    }
    case "start":
      return { step: "busy", label: "Starting the model", percent: 100 };
    case "window":
      return {
        step: "busy",
        label:
          message.total > 1
            ? `Counting: part ${Math.min(message.done + 1, message.total)} of ${message.total}`
            : "Counting",
        percent: (100 * message.done) / message.total,
      };
    default:
      return null;
  }
}

export function App(): React.JSX.Element {
  const [picture, setPicture] = useState<Picture | null>(null);
  const [scale, setScale] = useState(SAMPLE_SCALE);
  const [state, setState] = useState<State>({ step: "ready" });
  const [dragging, setDragging] = useState(false);
  const worker = useRef<Worker | null>(null);
  const download = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const loads = useRef(0);

  const open = useCallback(async (source: Blob | null): Promise<void> => {
    const load = ++loads.current;
    // No count while the picture changes: its boxes would land on the next one.
    setState({ step: "busy", label: "Opening the image", percent: null });
    try {
      const blob = source ?? (await (await fetch(SAMPLE)).blob());
      const bitmap = await createImageBitmap(blob);
      if (load !== loads.current) return; // a newer picture was chosen
      setPicture((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return { url: URL.createObjectURL(blob), bitmap, sample: !source };
      });
      if (!source) setScale(SAMPLE_SCALE);
      setState({ step: "ready" });
    } catch {
      if (load !== loads.current) return;
      setState({
        step: "failed",
        title: "This file could not be opened",
        detail: "Use a JPEG, PNG or WebP image.",
      });
    }
  }, []);

  const stop = useCallback((): void => {
    download.current?.abort();
    worker.current?.terminate();
    worker.current = null;
  }, []);

  useEffect(() => {
    void open(null);
    return stop;
  }, [open, stop]);

  const busy = state.step === "busy";
  const scaleCm = parseScale(scale);
  const plan =
    picture && scaleCm
      ? planImage(
          picture.bitmap.width,
          picture.bitmap.height,
          scaleCm,
          MANIFEST,
        )
      : null;
  const covers =
    picture && scaleCm
      ? [picture.bitmap.width, picture.bitmap.height].map((px) =>
          Math.round((px * scaleCm) / 100),
        )
      : null;

  const count = async (): Promise<void> => {
    if (!picture || !plan || plan.tooLarge) return;
    setState({ step: "busy", label: "Preparing the image", percent: null });
    const failed = (message: string, step: "model" | "count"): void => {
      // A runtime that failed to start stays broken: the next try gets a new worker.
      stop();
      setState({
        step: "failed",
        title:
          step === "model"
            ? "The model could not be loaded"
            : "Counting did not work",
        detail: `${message.trim().replace(/\.+$/, "")}. Try again in a moment.`,
      });
    };
    worker.current ??= new Worker(new URL("./worker.ts", import.meta.url), {
      type: "module",
    });
    const current = worker.current;
    current.onmessage = (event: MessageEvent<CountMessage>): void => {
      const message = event.data;
      if (message.type === "error") {
        failed(message.message, message.step);
      } else if (message.type === "done") {
        setState({
          step: "done",
          result: {
            boxes: message.vehicles.map((v) =>
              boxCorners(v)
                .map((p) => p.map((n) => (n / plan.factor).toFixed(1)).join())
                .join(" "),
            ),
            medianLengthM: suspiciousLength(
              message.vehicles,
              plan.metersPerPixel,
            ),
          },
        });
      } else {
        const next = busyState(message);
        if (next) setState(next);
      }
    };
    current.onerror = (event): void =>
      failed(event.message || "The browser stopped the calculation", "count");
    let step: "model" | "count" = "model";
    const abort = new AbortController();
    download.current = abort;
    try {
      const runtime = await loadRuntime((loaded, total) => {
        const next = busyState({ type: "download", loaded, total }, "runtime");
        if (next && !abort.signal.aborted) setState(next);
      }, abort.signal);
      if (abort.signal.aborted) return;
      step = "count";
      const data = resample(picture.bitmap, plan.width, plan.height);
      const request: CountRequest = {
        runtime,
        image: { data, width: plan.width, height: plan.height },
        metersPerPixel: plan.metersPerPixel,
      };
      current.postMessage(request, [data.buffer]);
    } catch (e) {
      if (abort.signal.aborted) return;
      failed(e instanceof Error ? e.message : String(e), step);
    }
  };

  const cancel = (): void => {
    loads.current++; // a picture still being opened is dropped
    stop();
    setState({ step: "ready" });
  };

  const drop = (event: DragEvent): void => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file && !busy) void open(file);
  };

  const boxes = state.step === "done" ? state.result.boxes : [];

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          Count vehicles in an aerial image
        </h1>
        <p className="text-muted-foreground">
          The model runs in your browser. Your image is not uploaded.
        </p>
      </header>

      <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_20rem]">
        <figure className="flex min-w-0 flex-col gap-2">
          <div
            role="group"
            aria-label="Aerial image. Drop another image here to open it."
            className={`relative min-h-40 overflow-hidden rounded-lg border bg-muted ${dragging ? "ring-2 ring-ring" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(!busy);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={drop}
          >
            {picture && (
              <>
                <img
                  src={picture.url}
                  alt={
                    picture.sample
                      ? "Aerial image of rows of parked cars"
                      : "Your aerial image"
                  }
                  className="block w-full"
                />
                <svg
                  aria-hidden="true"
                  viewBox={`0 0 ${picture.bitmap.width} ${picture.bitmap.height}`}
                  className="absolute inset-0 size-full"
                >
                  {boxes.map((points) => (
                    <polygon
                      key={points}
                      points={points}
                      fill="none"
                      stroke="#ffd60a"
                      strokeWidth={2}
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                </svg>
              </>
            )}
          </div>
          {picture?.sample && (
            <figcaption className="text-xs text-muted-foreground">
              Example picked because it is open and clearly visible. Image:
              Geoportal Berlin / Digitale farbige TrueOrthophotos 2024,{" "}
              <span className="whitespace-nowrap">dl-de/zero-2-0</span>.
            </figcaption>
          )}
        </figure>

        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              aria-label="Choose an aerial image"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = ""; // the same file can be chosen again
                if (file) void open(file);
              }}
            />
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
            >
              <ImageUp /> Choose image
            </Button>
            {picture && !picture.sample && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => void open(null)}
              >
                Show example
              </Button>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="scale">Scale in centimetres per pixel</Label>
            <Input
              id="scale"
              inputMode="decimal"
              className="w-24"
              value={scale}
              disabled={busy}
              aria-invalid={scaleCm === null}
              aria-describedby="scale-help"
              onChange={(event) => {
                setScale(event.target.value);
                setState({ step: "ready" });
              }}
            />
            <p id="scale-help" className="text-sm text-muted-foreground">
              {covers === null
                ? `Enter a number from ${MIN_SCALE_CM} to ${MAX_SCALE_CM}.`
                : plan?.tooLarge
                  ? `At this scale the image covers ${covers[0]} × ${covers[1]} m. Crop it to at most ${MAX_SIDE_M} × ${MAX_SIDE_M} m.`
                  : `At this scale the image covers ${covers[0]} × ${covers[1]} m. A wrong scale gives a wrong count.`}
            </p>
          </div>

          {state.step === "busy" ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm" role="status">
                {state.label}
              </p>
              <Progress value={state.percent ?? 0} aria-label={state.label} />
              <Button variant="outline" className="self-start" onClick={cancel}>
                Cancel
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Button
                size="lg"
                className="self-start"
                disabled={!plan || plan.tooLarge}
                onClick={() => void count()}
              >
                Count vehicles
              </Button>
              {state.step === "ready" && (
                <p className="text-sm text-muted-foreground">
                  The first count downloads about 55 MB.
                </p>
              )}
            </div>
          )}

          <div aria-live="polite" className="flex flex-col gap-3">
            {state.step === "done" && (
              <>
                <p>
                  <span className="text-5xl font-semibold tabular-nums">
                    {boxes.length}
                  </span>{" "}
                  <span className="text-lg">
                    {boxes.length === 1 ? "vehicle" : "vehicles"}
                  </span>
                </p>
                {state.result.medianLengthM !== null && (
                  <Alert variant="warning">
                    <AlertTitle>Check the scale</AlertTitle>
                    <AlertDescription>
                      At this scale a typical vehicle here is{" "}
                      {state.result.medianLengthM.toFixed(1)} m long. Most cars
                      are 4 to 5 m.
                    </AlertDescription>
                  </Alert>
                )}
                <p className="text-sm text-muted-foreground">
                  An estimate for screening. The model counts slightly too few
                  vehicles and misses those under roofs or trees.
                </p>
              </>
            )}
            {state.step === "failed" && (
              <Alert variant="destructive">
                <AlertTitle>{state.title}</AlertTitle>
                <AlertDescription>{state.detail}</AlertDescription>
              </Alert>
            )}
          </div>
        </div>
      </div>

      <footer className="flex flex-col gap-2 border-t pt-4 text-sm text-muted-foreground">
        <p>
          Made for German state orthophotos: images taken straight down, 10 to
          20 cm per pixel. Satellite images were not tested.
        </p>
        <p className="flex flex-wrap gap-x-4 gap-y-1">
          <a
            className="underline underline-offset-4"
            href={MODEL_PAGE}
            target="_blank"
            rel="noreferrer"
          >
            Model and accuracy
          </a>
          <a
            className="underline underline-offset-4"
            href={SOURCE_PAGE}
            target="_blank"
            rel="noreferrer"
          >
            Source code (AGPL-3.0)
          </a>
        </p>
      </footer>
    </main>
  );
}
