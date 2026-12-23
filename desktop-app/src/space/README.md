# Browser demo of the vehicle model

A page that counts vehicles in one aerial image, made as a static Hugging
Face Space: Hugging Face only serves the files, the model runs in the
visitor's browser. Static Spaces are free.

| File                         | What it does                                                                       |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| `App.tsx`                    | The page: image, scale, count, boxes                                               |
| `worker.ts`                  | Runs the model with ONNX Runtime Web off the page's thread                         |
| `count.ts`                   | Windows, inference and merge, with the app's own modules (`yolo.ts`, `onnx-infer`) |
| `model.ts`                   | Downloads the model the app pins, checks its SHA-256, keeps it in the cache        |
| `dealer_vehicles.json`       | Copy of the pinned manifest; a test checks it against `model-release.json`         |
| `public/`                    | Copied as is: the Space's card (`README.md`), the example image, the theme script  |
| `../../vite.space.config.ts` | Build, Content Security Policy, licence files                                      |

## Rules

- The page fetches the runtime's WebAssembly file and hands it to the worker
  (`runtime.ts`). A private Space refuses the worker's own requests to it.
- The image never leaves the page. The policy allows requests only to the
  page's own files, `huggingface.co` and its download hosts (`*.hf.co`).
- One thread, WebAssembly only. Several threads need a cross-origin isolated
  page, which an embedded Space is not. Measured in Chrome on an M4 (23 Dec
  2026): about 0.9 s per 64 × 64 m window, 1 s for the example, 11 s for
  192 × 192 m.
- The counts are the app's: 73, 152 and 269 vehicles on three validation
  sites, the same as the app's detector on the same images, and 83 on the
  example. Repeat this check after a change to the detector or to ONNX
  Runtime Web. Do not use the test sites for it.
- A new model needs the new manifest copied here when `model-release.json`
  changes; the test fails until then.

## Build and view

From `desktop-app/`:

```bash
npm run build:space
npx vite preview --config vite.space.config.ts
```

The files go to `training/space-dist/` (git-ignored), the preview runs on
`http://127.0.0.1:5292`.

## Publish

1. On huggingface.co, signed in as the owner: New → Space, name
   `vehicle-counter`, licence `agpl-3.0`, SDK "Static", template "Blank",
   first "Private".
2. Upload the build, from the repository root:

   ```bash
   hf upload JanisKre/vehicle-counter training/space-dist . --repo-type space --delete "*"
   ```

   `hf` is Hugging Face's command line client, signed in with
   `hf auth login`. `--delete "*"` removes files of an earlier build.

3. Write the new file list for the daily check (`model-watch.yml`) and commit
   it, in `training/`:

   ```bash
   python hub_watch.py list space-dist > space-files.json
   ```

4. Open the Space, count the example (83 vehicles), then set it to public
   under Settings.

The Space's card names the model, so the model page lists the Space by
itself. Push the source to `main` first: the card links to it.
