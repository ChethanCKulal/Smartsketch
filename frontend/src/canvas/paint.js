/**
 * How diagram content is painted for the current application theme.
 *
 * A diagram owns its colours, so a saved file always looks the way it was
 * drawn. The built-in palette is stored as one neutral set of values, though,
 * and a single set cannot suit both canvases. Values the user has not changed —
 * still exactly the built-in palette — therefore follow the theme at render
 * time: white paper with slate ink in light mode, and a raised slate fill with
 * light ink in dark mode. Any colour picked in the properties panel is used
 * exactly as chosen, and nothing here is ever written back into the diagram.
 *
 * Light paper is white with charcoal ink; the obsidian dark canvas sinks shapes
 * into graphite (#181818) with crisp white outlines and labels, so the diagram
 * stays the focus of the workspace.
 */

import { defaultStyle } from "../schema/canonical";

const BASE = defaultStyle();

// Theme counterpart of the built-in palette. Connectors are one step softer
// than shape outlines so arrows never fight the boxes they touch.
const PAINT = {
  light: { fill: "#ffffff", border: "#1c1917", color: "#1c1917", stroke: "#1c1917" },
  dark: { fill: "#181818", border: "#ffffff", color: "#ffffff", stroke: "#e5e7eb" },
};

// Decisions get a soft coral wash in light mode so the branch of a flowchart
// reads before the label does. Dark mode keeps the neutral graphite fill: a
// warm block of that size on the charcoal canvas would out-shout the diagram.
const DECISION_FILL = "#ffedd5";

// Group frames are drawn as a translucent wash, so they cannot use the opaque
// node palettes. They are stored in their dark form and remapped the same way.
const GROUP = { fill: "rgba(249,115,22,0.10)", border: "#f97316", color: "#fdba74" };
const GROUP_PAINT = {
  light: { fill: "rgba(234,88,12,0.06)", border: "#ea580c", color: "#9a3412" },
  dark: { fill: "rgba(99,102,241,0.12)", border: "#6366f1", color: "#a5b4fc" },
};

function isSame(value, target) {
  return String(value ?? "").toLowerCase() === String(target ?? "").toLowerCase();
}

/** The node style to paint with; untouched palette values follow the theme. */
export function paintNodeStyle(style, theme, type) {
  const palette = PAINT[theme] || PAINT.light;
  const painted = { ...(style || {}) };
  if (type === "group" && isSame(painted.border, GROUP.border)) {
    // The stored group border is the light palette's orange; dark mode paints
    // the frame in the indigo accent so it belongs to the brand.
    return { ...painted, ...(GROUP_PAINT[theme] || GROUP_PAINT.light) };
  }
  if (isSame(painted.fill, BASE.fill)) {
    const decisionWash = theme === "light" && (type === "decision" || type === "choice");
    painted.fill = decisionWash ? DECISION_FILL : palette.fill;
  }
  if (isSame(painted.border, BASE.border)) painted.border = palette.border;
  if (isSame(painted.color, BASE.color)) painted.color = palette.color;
  return painted;
}

/** The React Flow edge style to paint with, remapped the same way. */
export function paintEdgeStyle(style, theme) {
  const palette = PAINT[theme] || PAINT.light;
  const painted = { ...(style || {}) };
  if (isSame(painted.stroke, BASE.border)) painted.stroke = palette.stroke;
  return painted;
}
