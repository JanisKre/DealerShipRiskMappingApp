/**
 * Web demo of the app for the project website: parts of the unchanged
 * renderer (scenes.tsx, `?scene=`), with the preload bridge (`window.api`)
 * replaced by recorded answers of a real app on the public sample
 * portfolio. Nothing is fetched from another site: the page's CSP allows its
 * own files only, and map tiles come from the recording too (see images.ts).
 *
 * Development only: `?record=1` runs the whole app against a real one to
 * record it (scripts/record-demo.mjs); `?collect=1` also exposes the map's
 * tile layers, to list the tiles a scene uses (src/demo/README.md).
 */

/** The preload bridge's type (src/preload/index.d.ts declares window.api). */
type DrmApi = Window["api"];

const params = new URLSearchParams(location.search);

// The website passes its language and theme; the demo starts with them.
const theme = params.get("theme");
if (theme === "light" || theme === "dark") {
  localStorage.setItem("drm-theme", theme);
}
const lang = params.get("lang");

const recording = import.meta.env.DEV && params.get("record") === "1";

async function bridge(): Promise<DrmApi> {
  if (recording) {
    const record = await import("./record");
    record.trackTileLayers();
    (await import("./images")).loadServiceTiles();
    return record.createRecordApi();
  }
  const [{ createReplayApi }, { rewriteImageUrls }] = await Promise.all([
    import("./replay"),
    import("./images"),
  ]);
  await rewriteImageUrls();
  if (import.meta.env.DEV && params.get("collect") === "1") {
    (await import("./record")).trackTileLayers();
  }
  const language =
    lang === "de" || lang === "fr" || lang === "en" ? lang : "en";
  return await createReplayApi({ language });
}

window.api = await bridge();
if (recording) {
  await import("../renderer/src/main");
} else {
  const { SCENES, renderScene } = await import("./scenes");
  const wanted = params.get("scene");
  const scene = SCENES.find((s) => s === wanted) ?? "map";
  renderScene(scene, lang === "de" || lang === "fr" ? lang : "en", {
    // Embedded in the homepage, the page says it below the frame; opened on
    // its own, a bar above the scene says it (not while collecting tiles).
    bar: window.top === window.self && params.get("collect") !== "1",
  });
}
