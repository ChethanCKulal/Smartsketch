import { toPng, toSvg } from "html-to-image";
import { useDiagramStore } from "../../state/diagramStore";
import { download, downloadJson, safeFileName } from "../../utils/download";

function currentDiagram() {
  return useDiagramStore.getState().diagram;
}

/**
 * Rasterise the current page. `background` is "#ffffff" for a paper-white export
 * or "transparent" to keep the diagram free of a canvas colour.
 */
export async function exportPng({ background = "#ffffff" } = {}) {
  const el = document.querySelector(".react-flow__viewport");
  if (!el) throw new Error("Canvas not ready.");
  const dataUrl = await toPng(el, {
    backgroundColor: background === "transparent" ? undefined : background,
    pixelRatio: 2,
  });
  const res = await fetch(dataUrl);
  download(`${safeFileName(currentDiagram().meta?.name || "smartsketch")}.png`, await res.blob());
}

/**
 * Prefer the deterministic backend SVG renderer (same canonical JSON the canvas
 * uses). `theme` selects the dark charcoal canvas or the light paper one;
 * "transparent" background drops the canvas fill entirely. If the backend is
 * offline, fall back to rasterizing the live DOM.
 */
export async function exportSvg({ background = "#ffffff", theme = "light" } = {}) {
  const diagram = currentDiagram();
  const transparent = background === "transparent";
  try {
    const res = await fetch("/api/export/svg", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ diagram, theme, transparent }),
    });
    if (!res.ok) throw new Error(`Backend export failed (${res.status})`);
    download(`${safeFileName(diagram.meta?.name || "smartsketch")}.svg`, await res.blob());
    return "server";
  } catch {
    const el = document.querySelector(".react-flow__viewport");
    if (!el) throw new Error("Canvas not ready.");
    const dataUrl = await toSvg(el, {
      backgroundColor: transparent ? undefined : background,
    });
    const res = await fetch(dataUrl);
    download(`${safeFileName(diagram.meta?.name || "smartsketch")}.svg`, await res.blob());
    return "client";
  }
}

/** Write a whole document (every page) to disk. Throws if the browser refuses. */
export function writeDocumentFile(payload, name) {
  downloadJson(`${safeFileName(name, "sketchcanvas")}.json`, payload);
}

export function openJsonFile(file) {
  return file.text().then((text) => JSON.parse(text));
}
