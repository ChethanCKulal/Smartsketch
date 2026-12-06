/**
 * Cloud persistence for the open project.
 *
 * Responsibilities:
 *  - keep the page ↔ database-row mapping used by the saver
 *  - autosave with coalescing: one request in flight at a time, and an edit
 *    made during a save schedules exactly one follow-up save
 *  - optimistic concurrency: each row update carries the `updated_at` it was
 *    read with, so an older tab can never overwrite a newer save
 *  - explicit version snapshots plus throttled automatic ones
 *
 * The editor itself (diagramStore / React Flow) is not modified or duplicated:
 * this store reads the same canonical document the editor edits.
 */

import { create } from "zustand";
import { ACTIONS } from "../canvas/commands/types";
import { getSupabase } from "../lib/supabase";
import {
  createVersion,
  listVersions,
  uploadOriginalImage,
  uploadThumbnail,
} from "../services/projects";
import { documentSnapshot, stableStringify } from "../schema/document";
import { captureThumbnail } from "../services/thumbnail";
import { useAuthStore } from "./authStore";
import { useDiagramStore } from "./diagramStore";

// A thumbnail raster is comparatively expensive; once per 20s is plenty.
const THUMBNAIL_INTERVAL_MS = 20000;
// Automatic versions are deliberately sparse: a snapshot per 5 minutes of
// editing, never one per keystroke. An explicit Save (button or Ctrl+S) always
// records a version, so the Versions dialog is optional rather than a step.
const AUTO_VERSION_INTERVAL_MS = 5 * 60 * 1000;

let running = null;
// Bumped by attach()/detach(): a save that started in one project may finish,
// but it must never write its page mapping or project state into another one.
let session = 0;
let queued = false;
let queuedManual = false;
let lastThumbnailAt = 0;
let lastVersionAt = 0;
// pageId → signature of the last snapshot written, so pressing Save twice
// without touching the canvas does not store the same version again.
let versionedPages = {};

/**
 * Decide what a save must do to the `diagrams` rows for a document. Pure, so
 * the "update, never insert twice" rule can be checked without a database.
 *
 * A page whose row is already known is updated; only a page with no row at all
 * is inserted.
 */
export function planPageWrites(pages, pageRows) {
  const updates = [];
  const inserts = [];
  (pages || []).forEach((page, index) => {
    const patch = {
      diagram_name: page.name || `Page ${index + 1}`,
      diagram_type: page.diagram.diagram_type,
      diagram_json: page.diagram,
      sort_order: index,
    };
    const known = (pageRows || {})[page.id];
    if (known?.rowId) {
      updates.push({
        pageId: page.id,
        rowId: known.rowId,
        updatedAt: known.updatedAt || null,
        patch,
      });
    } else {
      inserts.push({ pageId: page.id, patch });
    }
  });

  const pageIds = new Set((pages || []).map((page) => page.id));
  const deletes = Object.entries(pageRows || {})
    .filter(([pageId]) => !pageIds.has(pageId))
    .map(([, row]) => row.rowId);

  return { updates, inserts, deletes };
}

class SaveConflict extends Error {
  constructor() {
    super("This page changed elsewhere.");
    this.name = "SaveConflict";
  }
}

async function syncDocument(get, set, options = {}) {
  const { project } = get();
  const supabase = getSupabase();
  const authUser = useAuthStore.getState().user;
  if (!supabase || !project) return false;
  if (!authUser) {
    set({ saveState: "error", saveError: "Sign in to save this project." });
    return false;
  }

  const editor = useDiagramStore.getState();
  const doc = editor.document;
  const activePageId = editor.activePageId;
  // The rows this save owns, captured before the first await. A detach or a
  // newly opened project while the request is in flight must never be able to
  // turn an update into an insert — that is what duplicated every page.
  const mySession = session;
  const savedRows = { ...get().pageRows };
  // What the document looked like when this save started; used to decide
  // whether the document may be marked clean afterwards.
  const savedSnapshot = documentSnapshot(doc);
  const manual = Boolean(options.manual);
  // Every manual save stores a version; automatic saves only now and then.
  const versionDue = manual || Date.now() - lastVersionAt >= AUTO_VERSION_INTERVAL_MS;
  let versionError = null;

  set({ saveState: "saving", saveError: null });

  try {
    const projectName = String(doc.name || "").trim() || project.name;
    const { error: projectError } = await supabase
      .from("projects")
      .update({ project_name: projectName, updated_at: new Date().toISOString() })
      .eq("id", project.id);
    if (projectError) throw projectError;

    // --- thumbnail (best effort, throttled) -------------------------------
    let thumbnailUrl = null;
    if ((manual || options.thumbnail !== false) && Date.now() - lastThumbnailAt >= THUMBNAIL_INTERVAL_MS) {
      lastThumbnailAt = Date.now();
      const blob = await captureThumbnail();
      if (blob) {
        try {
          thumbnailUrl = await uploadThumbnail(authUser.id, project.id, blob);
        } catch {
          thumbnailUrl = null;
        }
      }
    }

    // --- uploaded sketch (best effort) ------------------------------------
    const pending = get().pendingOriginal;
    let originalPath = null;
    if (pending?.blob) {
      try {
        originalPath = await uploadOriginalImage(authUser.id, project.id, pending.blob, pending.name);
      } catch {
        originalPath = null;
      }
    }

    // --- pages ------------------------------------------------------------
    const plan = planPageWrites(doc.pages, savedRows);
    const nextRows = { ...savedRows };

    for (const item of plan.updates) {
      const patch = { ...item.patch };
      if (item.pageId === activePageId && thumbnailUrl) patch.thumbnail_url = thumbnailUrl;
      if (item.pageId === activePageId && originalPath) patch.original_image_url = originalPath;
      let query = supabase.from("diagrams").update(patch).eq("id", item.rowId);
      // Optimistic lock: only write the row version this client read.
      if (item.updatedAt) query = query.eq("updated_at", item.updatedAt);
      const { data, error } = await query.select("id, updated_at");
      if (error) throw error;
      if (!data || data.length === 0) throw new SaveConflict();
      nextRows[item.pageId] = { rowId: item.rowId, updatedAt: data[0].updated_at };
    }

    for (const item of plan.inserts) {
      // A row appeared for this page while the save was running: update it on
      // the next pass instead of inserting a second copy of the same page.
      if (nextRows[item.pageId]?.rowId) continue;
      const patch = { ...item.patch };
      if (item.pageId === activePageId && thumbnailUrl) patch.thumbnail_url = thumbnailUrl;
      if (item.pageId === activePageId && originalPath) patch.original_image_url = originalPath;
      const { data, error } = await supabase
        .from("diagrams")
        .insert({ project_id: project.id, ...patch })
        .select("id, updated_at")
        .single();
      if (error) throw error;
      nextRows[item.pageId] = { rowId: data.id, updatedAt: data.updated_at };
    }

    // --- pages removed from the document ----------------------------------
    if (plan.deletes.length) {
      const { error } = await supabase.from("diagrams").delete().in("id", plan.deletes);
      if (error) throw error;
      const pageIds = new Set(doc.pages.map((page) => page.id));
      for (const pageId of Object.keys(nextRows)) {
        if (!pageIds.has(pageId)) delete nextRows[pageId];
      }
    }

    // Only the session that started this save may publish its mapping; a
    // project opened meanwhile owns the store now.
    if (session === mySession) set({ pageRows: nextRows });

    if (pending?.blob && session === mySession) set({ pendingOriginal: null });

    // --- mark the editor document clean -----------------------------------
    const current = useDiagramStore.getState();
    if (session === mySession && documentSnapshot(current.document) === savedSnapshot) {
      current.markSaved?.(savedSnapshot);
    }

    // --- version snapshot (manual saves always, autosaves every so often) --
    if (versionDue) {
      const row = nextRows[activePageId];
      const page = doc.pages.find((item) => item.id === activePageId);
      const hasContent = (page?.diagram?.nodes?.length || 0) + (page?.diagram?.edges?.length || 0) > 0;
      lastVersionAt = Date.now();
      const signature = page ? stableStringify(page.diagram) : null;
      // Saving without changing anything (Save pressed twice, or Save right
      // after an autosave) must not add the same snapshot again.
      if (row?.rowId && hasContent && versionedPages[activePageId] !== signature) {
        try {
          await createVersion(row.rowId, page.diagram);
          versionedPages[activePageId] = signature;
        } catch (error) {
          // The document is saved either way; the chip reports the snapshot.
          versionError = error?.message || "unknown error";
        }
      }
    }

    // Reported once both the page rows and the snapshot are written, so the
    // "Saved" chip never claims a version that is still in flight.
    if (session !== mySession) return true;
    set({
      project: { ...project, name: projectName },
      saveState: "saved",
      saveError: versionError
        ? `Saved, but this page's version could not be recorded: ${versionError}`
        : null,
      lastSavedAt: new Date().toISOString(),
    });

    return true;
  } catch (error) {
    if (error instanceof SaveConflict) {
      set({
        saveState: "conflict",
        saveError:
          "This project was saved somewhere else more recently. Reload the page to open the latest version before editing again.",
      });
      return false;
    }
    set({
      saveState: "error",
      saveError: `Could not save: ${error?.message || "unknown error"}. Your work is still open.`,
    });
    return false;
  }
}

export const useProjectStore = create((set, get) => ({
  project: null,
  pageRows: {},
  saveState: "idle", // idle | saving | saved | error | conflict
  saveError: null,
  lastSavedAt: null,
  versions: [],
  versionsPageId: null,
  versionsLoading: false,
  versionsError: null,
  pendingOriginal: null,

  attach({ project, pageRows }) {
    session += 1;
    running = null;
    queued = false;
    queuedManual = false;
    lastThumbnailAt = 0;
    lastVersionAt = 0;
    versionedPages = {};
    set({
      project,
      pageRows: pageRows || {},
      saveState: "idle",
      saveError: null,
      lastSavedAt: null,
      versions: [],
      versionsPageId: null,
      versionsLoading: false,
      versionsError: null,
      pendingOriginal: null,
    });
  },

  /**
   * Release the cloud binding. An in-flight save is allowed to finish (it keeps
   * the page mapping it started with), and the store is cleared only afterwards
   * — clearing it first is what used to make the closing save insert a second
   * copy of every page.
   */
  detach() {
    session += 1;
    const mySession = session;
    const clear = () => {
      // Another attach/detach took over while the save was finishing.
      if (session !== mySession) return;
      running = null;
      queued = false;
      queuedManual = false;
      versionedPages = {};
      set({
        project: null,
        pageRows: {},
        saveState: "idle",
        saveError: null,
        lastSavedAt: null,
        versions: [],
        versionsPageId: null,
        pendingOriginal: null,
      });
    };
    const inflight = running;
    if (inflight) inflight.then(clear, clear);
    else clear();
  },

  /** Hold the uploaded sketch until the next save uploads it. */
  setPendingOriginal(file) {
    set({ pendingOriginal: file ? { blob: file, name: file.name || "diagram.png" } : null });
  },

  /**
   * Save the document now. Concurrent calls share the in-flight request and
   * schedule at most one follow-up, so a rapid series of edits can never issue
   * overlapping writes that land out of order.
   */
  saveNow(options = {}) {
    if (!get().project) return Promise.resolve(false);
    if (running) {
      queued = true;
      // A Save pressed while an autosave is in flight still records a version.
      if (options.manual) queuedManual = true;
      return running;
    }
    const mySession = session;
    running = (async () => {
      let result = false;
      try {
        let first = true;
        do {
          queued = false;
          const manual = first ? Boolean(options.manual) : queuedManual;
          queuedManual = false;
          result = await syncDocument(get, set, { ...options, manual });
          first = false;
          // A detached or newly opened project must not be saved again here.
          if (session !== mySession) break;
        } while (queued && result);
      } finally {
        running = null;
        queuedManual = false;
      }
      return result;
    })();
    return running;
  },

  /**
   * Save and snapshot the current page as a numbered version. This is what the
   * toolbar Save, Ctrl+S and the Versions dialog's button all run.
   */
  async saveVersion() {
    if (!get().project) return { ok: false, error: "Open a project first." };

    const activePageId = useDiagramStore.getState().activePageId;
    const row = get().pageRows[activePageId];
    if (!row?.rowId) return { ok: false, error: "Save this page before creating a version." };

    const diagram = useDiagramStore.getState().diagram;
    const hasContent = (diagram.nodes?.length || 0) + (diagram.edges?.length || 0) > 0;
    if (!hasContent) return { ok: false, error: "There is nothing on this page to version yet." };

    const signature = stableStringify(diagram);
    const already = versionedPages[activePageId] === signature;

    const saved = await get().saveNow({ manual: true });
    if (!saved) return { ok: false, error: get().saveError || "Could not save this page." };

    // The save itself writes the version; only reload the list for the dialog.
    await get().loadVersions();
    const versionFailure = get().saveError;
    if (versionFailure) return { ok: false, error: versionFailure };
    return { ok: true, created: !already };
  },

  async loadVersions() {
    const activePageId = useDiagramStore.getState().activePageId;
    const row = get().pageRows[activePageId];
    if (!row?.rowId) {
      set({ versions: [], versionsPageId: activePageId, versionsLoading: false, versionsError: null });
      return [];
    }
    set({ versionsLoading: true, versionsPageId: activePageId, versionsError: null });
    try {
      const versions = await listVersions(row.rowId);
      set({ versions, versionsLoading: false });
      return versions;
    } catch (error) {
      set({ versionsLoading: false, versionsError: error?.message || "Could not load versions." });
      return [];
    }
  },

  /**
   * Restore a snapshot into the active page. The current state is versioned
   * first, so restoring is itself undoable both through history and the list.
   */
  async restoreVersion(version) {
    if (!get().project || !version?.diagram_json) {
      return { ok: false, error: "That version could not be read." };
    }
    await get().saveVersion();
    const result = useDiagramStore.getState().dispatch({
      action: ACTIONS.LOAD_DIAGRAM,
      payload: { diagram: version.diagram_json },
    });
    if (!result.ok) return { ok: false, error: result.error };
    await get().saveNow({ manual: true });
    return { ok: true, version };
  },

  dismissError() {
    const state = get().saveState;
    if (state === "error" || state === "conflict") {
      set({ saveState: "idle", saveError: null });
    }
  },
}));

/** True when the editor has unsaved changes. Used by the autosave hook. */
export function projectIsDirty() {
  return useDiagramStore.getState().isDirty();
}
