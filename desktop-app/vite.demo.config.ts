import { readFileSync } from "fs";
import { resolve } from "path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const { version } = JSON.parse(
  readFileSync(resolve(__dirname, "package.json"), "utf-8"),
) as { version: string };

// The web demo of the project website (src/demo/README.md): the renderer
// with recorded answers. Its policy allows the page's own files only, so
// nothing a visitor does reaches another host. Build only: the dev server
// injects an inline React Refresh preamble.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");

function contentSecurityPolicy(): Plugin {
  return {
    name: "demo-content-security-policy",
    apply: "build",
    transformIndexHtml: () => [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: CSP },
        injectTo: "head-prepend",
      },
    ],
  };
}

export default defineConfig({
  root: resolve(__dirname, "src/demo"),
  base: "./",
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    {
      // Tailwind looks for class names below the Vite root (src/demo); the
      // renderer's components live elsewhere.
      name: "demo-tailwind-source",
      enforce: "pre",
      transform(code, id) {
        if (!id.endsWith("/src/renderer/src/styles/globals.css")) return null;
        const renderer = resolve(__dirname, "src/renderer/src");
        return `${code}\n@source "${renderer}";\n`;
      },
    },
    react(),
    tailwindcss(),
    contentSecurityPolicy(),
  ],
  resolve: {
    alias: {
      "@renderer": resolve(__dirname, "src/renderer/src"),
      "@shared": resolve(__dirname, "src/shared"),
      "@datasets": resolve(__dirname, "../datasets/data"),
      "@demo": resolve(__dirname, "src/demo"),
    },
  },
  server: {
    port: 5288,
    strictPort: true,
    fs: { allow: [resolve(__dirname, "..")] },
  },
  // Into the website's public folder (ignored by git); its build copies it
  // to /demo/.
  build: {
    outDir: resolve(__dirname, "../website/public/demo"),
    emptyOutDir: true,
    target: "es2022",
    // As the app's renderer build (electron.vite.config.ts): the CSS
    // minifier rejects the map editor's inline SVG icons.
    cssMinify: false,
  },
});
