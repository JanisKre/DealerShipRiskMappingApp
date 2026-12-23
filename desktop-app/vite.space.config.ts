import { appendFileSync, copyFileSync, readFileSync } from "fs";
import { resolve } from "path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import release from "./src/shared/model-release.json";
import tailwindcss from "@tailwindcss/vite";

// The page may load its own files and, for the model, its repo on Hugging Face
// and their download hosts. Images stay on the page. Build only: the dev server injects
// an inline React Refresh preamble.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob:",
  `connect-src 'self' https://huggingface.co/${release.huggingFace.repository}/ https://*.hf.co`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

const outDir = resolve(__dirname, "../training/space-dist");

function spaceFiles(): Plugin {
  return {
    name: "space-files",
    apply: "build",
    transformIndexHtml: () => [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: CSP },
        injectTo: "head-prepend",
      },
    ],
    closeBundle: () => {
      copyFileSync(
        resolve(__dirname, "../LICENSE"),
        resolve(outDir, "LICENSE"),
      );
      copyFileSync(
        resolve(__dirname, "../website/public/favicon.svg"),
        resolve(outDir, "favicon.svg"),
      );
      // The worker's packages are missing from Vite's list, and this one
      // ships no licence file.
      const { version } = JSON.parse(
        readFileSync(
          resolve(__dirname, "node_modules/onnxruntime-web/package.json"),
          "utf-8",
        ),
      ) as { version: string };
      appendFileSync(
        resolve(outDir, "THIRD_PARTY_LICENSES.md"),
        `
## onnxruntime-web - ${version} (MIT)

MIT License

Copyright (c) Microsoft Corporation

${MIT}

Notices of the code it contains: https://github.com/microsoft/onnxruntime/blob/v${version}/ThirdPartyNotices.txt
`,
      );
    },
  };
}

/**
 * Browser demo of the vehicle model, a static Hugging Face Space
 * (src/space/README.md). It is never part of the Electron app. Output goes to
 * training/space-dist/, which is git-ignored.
 */
export default defineConfig({
  root: resolve(__dirname, "src/space"),
  base: "./",
  plugins: [react(), tailwindcss(), spaceFiles()],
  resolve: {
    alias: {
      "@renderer": resolve(__dirname, "src/renderer/src"),
      "@shared": resolve(__dirname, "src/shared"),
    },
  },
  worker: { format: "es" },
  server: { port: 5291, strictPort: true },
  preview: { port: 5292, strictPort: true },
  build: {
    outDir,
    emptyOutDir: true,
    target: "es2022",
    license: { fileName: "THIRD_PARTY_LICENSES.md" },
    chunkSizeWarningLimit: 1500,
  },
});
