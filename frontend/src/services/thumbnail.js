/**
 * Thumbnail capture for dashboard cards.
 *
 * Uses the same html-to-image rasteriser as the PNG export, at a small pixel
 * ratio so an autosave never spends seconds on a 4× screenshot. The canvas may
 * be unmounted (autosave after navigating away) — that is not an error.
 */

import { toPng } from "html-to-image";
import { canvasColor, useUiStore } from "../state/uiStore";

export async function captureThumbnail({ maxWidth = 640 } = {}) {
  if (typeof document === "undefined") return null;
  const viewport = document.querySelector(".react-flow__viewport");
  const pane = viewport?.closest(".react-flow");
  if (!viewport || !pane) return null;

  const rect = pane.getBoundingClientRect();
  if (rect.width < 40 || rect.height < 40) return null;

  const background = canvasColor(useUiStore.getState().canvasBackground, useUiStore.getState().theme);

  try {
    const dataUrl = await toPng(viewport, {
      backgroundColor: background === "transparent" ? "#141414" : background,
      pixelRatio: Math.min(1, Math.max(0.25, maxWidth / Math.max(rect.width, 1))),
      cacheBust: true,
      // Shapes are DOM/SVG, but the canvas itself must not inherit panel chrome.
      style: { transform: "none" },
      width: rect.width,
      height: rect.height,
    });
    const response = await fetch(dataUrl);
    return await response.blob();
  } catch {
    return null;
  }
}
