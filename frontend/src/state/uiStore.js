/**
 * Editor preferences that are not part of the diagram: application theme,
 * canvas background and grid. Persisted in the browser so a reload keeps them,
 * and deliberately kept out of the canonical diagram JSON — changing how the
 * canvas looks never rewrites a saved diagram.
 */

import { create } from "zustand";

const THEME_KEY = "sketchcanvas.theme";
const CANVAS_KEY = "sketchcanvas.canvas";
const GRID_KEY = "sketchcanvas.grid";

export const THEMES = ["dark", "light"];

export const CANVAS_BACKGROUNDS = [
  { id: "auto", label: "Match theme" },
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
  { id: "white", label: "White" },
  { id: "transparent", label: "Transparent" },
];

const CANVAS_COLORS = {
  dark: "#141414",
  light: "#faf9f6",
  white: "#ffffff",
};

// Grid tones: warm stone on the light paper, architectural graphite on the
// obsidian dark canvas.
const GRID_COLORS = { light: "#d6d3cd", dark: "#262626" };

function read(key, fallback) {
  try {
    const value = window.localStorage.getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode or a disabled store: the preference still works this session.
  }
}

function prefersDark() {
  try {
    return Boolean(window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  } catch {
    return false;
  }
}

/** A stored choice wins; otherwise the operating system decides. */
function initialTheme() {
  const stored = read(THEME_KEY, "");
  if (THEMES.includes(stored)) return stored;
  return prefersDark() ? "dark" : "light";
}

/** Paint the theme on the document so every surface switches at once. */
export function applyTheme(theme) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = theme;
}

const theme = initialTheme();
applyTheme(theme);

/** Follow the OS while the user has never picked a theme themselves. */
function watchSystemTheme() {
  try {
    const query = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!query?.addEventListener) return;
    query.addEventListener("change", (event) => {
      if (THEMES.includes(read(THEME_KEY, ""))) return;
      const next = event.matches ? "dark" : "light";
      applyTheme(next);
      useUiStore.setState({ theme: next });
    });
  } catch {
    // No media query support: the initial choice still applies.
  }
}

export const useUiStore = create((set, get) => ({
  theme,
  // "auto" follows the application theme until the user picks a canvas colour.
  canvasBackground: read(CANVAS_KEY, "auto"),
  gridVisible: read(GRID_KEY, "1") === "1",

  setTheme(next) {
    if (!THEMES.includes(next)) return;
    applyTheme(next);
    write(THEME_KEY, next);
    set({ theme: next });
  },

  toggleTheme() {
    get().setTheme(get().theme === "dark" ? "light" : "dark");
  },

  setCanvasBackground(next) {
    write(CANVAS_KEY, next);
    set({ canvasBackground: next });
  },

  setGridVisible(next) {
    write(GRID_KEY, next ? "1" : "0");
    set({ gridVisible: Boolean(next) });
  },
}));

watchSystemTheme();

/** The concrete background colour currently painted behind the diagram. */
export function canvasColor(canvasBackground, theme) {
  if (!canvasBackground || canvasBackground === "auto") {
    return theme === "light" ? CANVAS_COLORS.light : CANVAS_COLORS.dark;
  }
  if (canvasBackground === "transparent") return "transparent";
  return CANVAS_COLORS[canvasBackground] || canvasBackground;
}

/** The colour shape interiors (and hollow arrowheads) sit in front of. */
export function markerBackdrop(canvasBackground, theme) {
  const color = canvasColor(canvasBackground, theme);
  return color === "transparent" ? (theme === "light" ? "#faf9f6" : "#141414") : color;
}

/** A grid that stays visible on both light and dark canvases. */
export function gridColor(canvasBackground, theme) {
  const color = canvasColor(canvasBackground, theme);
  if (color === "transparent") return GRID_COLORS[theme] || GRID_COLORS.light;
  return luminance(color) > 0.55 ? GRID_COLORS.light : GRID_COLORS.dark;
}

export function isLightColor(color) {
  return luminance(color) > 0.55;
}

function luminance(color) {
  const hex = String(color || "").replace("#", "");
  if (hex.length !== 6) return 0;
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
