// Applies the colour scheme before first paint. Hugging Face passes its own
// theme as ?__theme=; otherwise the system setting decides. An external file,
// so the page's policy needs no 'unsafe-inline' for scripts.
(function () {
  var theme = new URLSearchParams(location.search).get("__theme");
  var dark =
    theme === "dark" ||
    (theme !== "light" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
})();
