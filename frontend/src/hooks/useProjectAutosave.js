import { useEffect } from "react";
import { documentSnapshot } from "../schema/document";
import { useDiagramStore } from "../state/diagramStore";
import { useProjectStore } from "../state/projectStore";

/**
 * Saves a cloud project a moment after the user stops editing.
 *
 * The debounce is on the canonical document, so dragging a node only schedules
 * one request once the drag settles, and selection/zoom changes never schedule
 * anything (they are not part of the document). `saveNow` itself coalesces
 * overlapping calls and refuses stale writes, so a slow save can never be
 * overtaken by a newer one.
 */
export function useProjectAutosave(enabled, { delay = 1400 } = {}) {
  const doc = useDiagramStore((s) => s.document);
  const savedSnapshot = useDiagramStore((s) => s.savedSnapshot);

  useEffect(() => {
    if (!enabled) return undefined;
    if (documentSnapshot(doc) === savedSnapshot) return undefined;
    const timer = window.setTimeout(() => {
      useProjectStore.getState().saveNow({ thumbnail: false });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [doc, savedSnapshot, enabled, delay]);

  // Leaving the tab is the last safe moment to write; a failed write is
  // reported by the save chip, never by throwing on unload.
  useEffect(() => {
    if (!enabled) return undefined;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        useProjectStore.getState().saveNow({ thumbnail: false });
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [enabled]);
}
