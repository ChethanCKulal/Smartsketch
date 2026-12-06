/**
 * The one "this will replace what is on the canvas" confirmation.
 *
 * The guard lives next to the replacement itself (`loadDiagram` asks this store
 * before it dispatches), so every path that drops a whole diagram onto an
 * occupied page — text-to-diagram, recognition, a single-page code import and
 * anything added later — goes through the same question. The dialog is rendered
 * once, from the root editor.
 */

import { create } from "zustand";

export const useReplaceStore = create((set, get) => ({
  // { title, message, confirmLabel, apply } or null
  pending: null,

  ask(request) {
    set({ pending: request });
  },

  confirm() {
    const request = get().pending;
    set({ pending: null });
    request?.apply?.();
  },

  cancel() {
    set({ pending: null });
  },
}));

/** Ask before replacing the current page's diagram. */
export function requestReplace(request) {
  useReplaceStore.getState().ask(request);
}
