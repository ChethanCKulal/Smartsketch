import { useEffect } from "react";
import { ACTIONS } from "../canvas/commands/types";
import { buildImportedDiagram, isSupportedDiagramXml, parseDrawioXml } from "../import/drawioXml";
import { looksLikeErSchemaXml, parseErSchemaXml } from "../import/erXml";
import { useDiagramStore } from "../state/diagramStore";

function isTypingTarget(target) {
  if (!target || typeof target !== "object") return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/**
 * Put draw.io XML straight onto the canvas.
 *
 * Pasting diagram XML is treated like dropping the drawing itself: it is read
 * and rendered immediately, with no confirmation step. The whole import is one
 * undoable load, and the import happens into the active page's notation.
 */
async function importPastedXml(text) {
  const store = useDiagramStore.getState();
  const family = store.diagram?.diagram_type || "flowchart";
  store.setStatus("Reading the pasted diagram XML…", "ok");

  try {
    const parsed = await parseDrawioXml(text);
    const pages = parsed.pages.map((page, index) => {
      const built = buildImportedDiagram(page, family);
      return {
        name: page.name || `Imported page ${index + 1}`,
        diagram: built.diagram,
        warnings: built.warnings,
        shapes: built.stats.shapes,
        connectors: built.stats.connectors,
      };
    });
    const shapes = pages.reduce((sum, page) => sum + page.shapes, 0);
    const connectors = pages.reduce((sum, page) => sum + page.connectors, 0);
    const warnings = pages.reduce((sum, page) => sum + page.warnings.length, 0);

    if (!shapes && !connectors) {
      store.setStatus("Nothing importable in that XML — the diagram was left untouched.", "error");
      return;
    }

    if (pages.length > 1) {
      store.importPages(pages.map((page) => ({ name: page.name, diagram: page.diagram })));
      store.setStatus(
        `Pasted ${plural(pages.length, "page")}: ${plural(shapes, "shape")}, ${plural(
          connectors,
          "connector"
        )}${warnings ? ` — ${plural(warnings, "warning")}` : ""}.`,
        warnings ? "warn" : "ok"
      );
    } else {
      // Pasting a whole diagram replaces the page, so an occupied page asks
      // first; the confirmation reports the paste once it really lands.
      const loaded = store.loadDiagram(pages[0].diagram, {
        after: (applied) => {
          if (!applied?.ok) return;
          store.setStatus(
            `Pasted ${plural(shapes, "shape")} and ${plural(connectors, "connector")} from the XML${
              warnings ? ` — ${plural(warnings, "warning")}` : ""
            }.`,
            warnings ? "warn" : "ok"
          );
        },
      });
      if (loaded?.pending) return;
      if (!loaded?.ok) {
        store.setStatus(loaded?.error || "The pasted XML could not be loaded.", "error");
        return;
      }
    }

    // The shapes land after React commits; fit once they are on the canvas.
    window.setTimeout(() => window.__scFit?.({ padding: 0.2 }), 120);
  } catch (error) {
    store.setStatus(error?.message || "The pasted XML could not be read.", "error");
  }
}

/**
 * Put an `<erDiagram>` schema straight onto the canvas as ER shapes.
 *
 * The schema states its own notation, so the page switches to the ER family and
 * the whole import is a single undoable load.
 */
async function importPastedErSchema(text) {
  const store = useDiagramStore.getState();
  store.setStatus("Reading the pasted ER schema…", "ok");

  try {
    const parsed = parseErSchemaXml(text);
    const { shapes, connectors } = parsed.stats;
    const warnings = parsed.warnings || [];

    if (!shapes && !connectors) {
      store.setStatus("Nothing importable in that schema — the diagram was left untouched.", "error");
      return;
    }

    const loaded = store.loadDiagram(parsed.diagram, {
      after: (applied) => {
        if (!applied?.ok) return;
        store.setStatus(
          `Pasted ${plural(shapes, "shape")} and ${plural(connectors, "connector")} from the ER schema${
            warnings.length ? ` — ${plural(warnings.length, "warning")}` : ""
          }.`,
          warnings.length ? "warn" : "ok"
        );
        window.setTimeout(() => window.__scFit?.({ padding: 0.2 }), 120);
      },
    });
    if (loaded?.pending) return;
    if (!loaded?.ok) {
      store.setStatus(loaded?.error || "The pasted ER schema could not be loaded.", "error");
      return;
    }
  } catch (error) {
    store.setStatus(error?.message || "The pasted ER schema could not be read.", "error");
  }
}

/**
 * One paste handler for the whole editor.
 *
 * Diagram XML is imported onto the canvas immediately. Anything else keeps the
 * previous behaviour: the editor's own clipboard is pasted as shapes. Text
 * fields are left completely alone.
 */
export function useClipboardPaste() {
  useEffect(() => {
    const onPaste = async (event) => {
      if (isTypingTarget(event.target)) return;
      const text = event.clipboardData?.getData("text/plain") || "";

      if (isSupportedDiagramXml(text)) {
        event.preventDefault();
        await importPastedXml(text);
        return;
      }

      if (looksLikeErSchemaXml(text)) {
        event.preventDefault();
        await importPastedErSchema(text);
        return;
      }

      const store = useDiagramStore.getState();
      if (store.clipboard.nodes?.length) {
        event.preventDefault();
        store.dispatch({ action: ACTIONS.PASTE, payload: store.clipboard });
      }
    };

    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);
}
