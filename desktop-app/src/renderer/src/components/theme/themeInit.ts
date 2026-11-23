// Applies the stored theme synchronously when the module loads (before the
// first render), so there is no light/dark flash. Source: localStorage['drm-theme'].
const stored = localStorage.getItem("drm-theme");
const theme =
  stored === "light" || stored === "dark" || stored === "system"
    ? stored
    : "system";
const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
const isDark = theme === "dark" || (theme === "system" && prefersDark);
document.documentElement.classList.toggle("dark", isDark);
