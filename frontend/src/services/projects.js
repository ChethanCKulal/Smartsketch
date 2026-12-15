/**
 * Project / diagram persistence on Supabase.
 *
 * Mapping to the database:
 *   projects           one editor document (name, description, timestamps)
 *   diagrams           one canonical React Flow diagram per editor page
 *   diagram_versions   explicit or throttled snapshots of one page
 *
 * `diagram_json` holds the *canonical* diagram object unchanged — node
 * positions, sizes, styles, locks, groups, edges, handles, markers, routing and
 * meta all round-trip exactly. The browser client is the only writer; Row Level
 * Security limits every statement to the signed-in user's own rows.
 */

import { emptyDiagram } from "../schema/canonical.js";
import { parseDocument } from "../schema/document.js";
import { IMAGE_BUCKET, THUMBNAIL_BUCKET, getSupabase, isSupabaseConfigured } from "../lib/supabase.js";
import { useDiagramStore } from "../state/diagramStore.js";

export const SETUP_MESSAGE =
  "Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env, then restart the dev server.";

const LIGHT_PROJECT_SELECT = `
  id, project_name, description, created_at, updated_at,
  diagrams (id, diagram_name, diagram_type, thumbnail_url, sort_order, updated_at)
`;

const FULL_PROJECT_SELECT = `
  id, project_name, description, created_at, updated_at,
  diagrams (id, diagram_name, diagram_type, thumbnail_url, original_image_url, sort_order, diagram_json, created_at, updated_at)
`;

function sizeOf(blob) {
  return blob?.size || 0;
}

function currentClient() {
  const supabase = getSupabase();
  if (!supabase) throw new Error(SETUP_MESSAGE);
  return supabase;
}

async function currentUser() {
  const supabase = currentClient();
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  if (!data?.user) throw new Error("You are not signed in.");
  return data.user;
}

function dbError(error, fallback) {
  const message = error?.message || fallback;
  return new Error(message);
}

function sortDiagrams(list) {
  return [...(list || [])].sort((a, b) => {
    const order = (a.sort_order ?? 0) - (b.sort_order ?? 0);
    return order !== 0 ? order : String(a.created_at || "").localeCompare(String(b.created_at || ""));
  });
}

/** The first page's type is the project's headline type on the dashboard. */
export function projectSummary(row) {
  const diagrams = sortDiagrams(row.diagrams);
  const primary = diagrams[0] || null;
  return {
    id: row.id,
    name: row.project_name || "Untitled project",
    description: row.description || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    pageCount: diagrams.length,
    diagramType: primary?.diagram_type || "flowchart",
    thumbnailUrl: primary?.thumbnail_url || null,
    diagrams,
  };
}

export async function listProjects() {
  const supabase = currentClient();
  const { data, error } = await supabase
    .from("projects")
    .select(LIGHT_PROJECT_SELECT)
    .order("updated_at", { ascending: false });
  if (error) throw dbError(error, "Could not load your projects.");
  return (data || []).map(projectSummary);
}

export async function getProject(projectId) {
  const supabase = currentClient();
  const { data, error } = await supabase
    .from("projects")
    .select(FULL_PROJECT_SELECT)
    .eq("id", projectId)
    .maybeSingle();
  if (error) throw dbError(error, "Could not open that project.");
  return data;
}

export async function createProject({ name, diagramType = "flowchart", description = "" }) {
  const supabase = currentClient();
  const user = await currentUser();
  const projectName = String(name || "").trim() || "Untitled project";

  const { data: project, error } = await supabase
    .from("projects")
    .insert({ user_id: user.id, project_name: projectName, description })
    .select("id, project_name, description, created_at, updated_at")
    .single();
  if (error) throw dbError(error, "Could not create the project.");

  const diagram = emptyDiagram(diagramType);
  const { data: page, error: pageError } = await supabase
    .from("diagrams")
    .insert({
      project_id: project.id,
      diagram_name: "Page 1",
      diagram_type: diagramType,
      diagram_json: { ...diagram, meta: { ...diagram.meta, name: projectName } },
      sort_order: 0,
    })
    .select("id, updated_at")
    .single();
  if (pageError) throw dbError(pageError, "Could not create the first page.");

  return {
    ...projectSummary({ ...project, diagrams: [{ ...page, diagram_name: "Page 1", diagram_type: diagramType, sort_order: 0 }] }),
  };
}

export async function renameProject(projectId, name) {
  const supabase = currentClient();
  const projectName = String(name || "").trim();
  if (!projectName) throw new Error("Give the project a name.");
  const { error } = await supabase
    .from("projects")
    .update({ project_name: projectName, updated_at: new Date().toISOString() })
    .eq("id", projectId);
  if (error) throw dbError(error, "Could not rename the project.");
  return projectName;
}

export async function updateProjectDescription(projectId, description) {
  const supabase = currentClient();
  const { error } = await supabase
    .from("projects")
    .update({ description: String(description || ""), updated_at: new Date().toISOString() })
    .eq("id", projectId);
  if (error) throw dbError(error, "Could not update the project.");
}

/** Remove the project's files, then the project (rows cascade). */
export async function deleteProject(project) {
  const supabase = currentClient();
  const user = await currentUser();
  if (user?.id) await removeProjectFiles(user.id, project.id);
  const { error } = await supabase.from("projects").delete().eq("id", project.id);
  if (error) throw dbError(error, "Could not delete the project.");
}

/** Delete one page/diagram without deleting its containing project. */
export async function deleteDiagram(projectId, diagramId) {
  const supabase = currentClient();
  const { count, error: countError } = await supabase
    .from("diagrams")
    .select("id", { count: "exact", head: true })
    .eq("project_id", projectId);
  if (countError) throw dbError(countError, "Could not check the project's pages.");
  if ((count || 0) <= 1) throw new Error("A project needs at least one page.");

  const { error } = await supabase
    .from("diagrams")
    .delete()
    .eq("id", diagramId)
    .eq("project_id", projectId);
  if (error) throw dbError(error, "Could not delete the page.");
}

async function removeProjectFiles(userId, projectId) {
  const supabase = getSupabase();
  if (!supabase) return;
  for (const bucket of [THUMBNAIL_BUCKET, IMAGE_BUCKET]) {
    try {
      const folder = `${userId}/${projectId}`;
      const { data } = await supabase.storage.from(bucket).list(folder, { limit: 100 });
      if (data?.length) {
        await supabase.storage.from(bucket).remove(data.map((file) => `${folder}/${file.name}`));
      }
    } catch {
      // A missing folder is not a failure; the project rows still go away.
    }
  }
}

/** Copy a project and every page into a new project owned by the same user. */
export async function duplicateProject(projectId, name) {
  const supabase = currentClient();
  const user = await currentUser();
  const project = await getProject(projectId);
  if (!project) throw new Error("Project not found.");

  const copyName = String(name || "").trim() || `${project.project_name} copy`;
  const { data: copy, error } = await supabase
    .from("projects")
    .insert({ user_id: user.id, project_name: copyName, description: project.description || "" })
    .select("id, project_name, description, created_at, updated_at")
    .single();
  if (error) throw dbError(error, "Could not duplicate the project.");

  const rows = sortDiagrams(project.diagrams).map((page, index) => ({
    project_id: copy.id,
    diagram_name: page.diagram_name,
    diagram_type: page.diagram_type,
    diagram_json: page.diagram_json || emptyDiagram(page.diagram_type),
    thumbnail_url: page.thumbnail_url,
    original_image_url: page.original_image_url,
    sort_order: index,
  }));
  if (rows.length) {
    const { error: pageError } = await supabase.from("diagrams").insert(rows);
    if (pageError) throw dbError(pageError, "Could not copy the project's pages.");
  }
  return projectSummary({ ...copy, diagrams: rows });
}

// ------------------------------------------------------------------ files --

export async function uploadThumbnail(userId, projectId, blob) {
  const supabase = currentClient();
  const path = `${userId}/${projectId}/thumb.png`;
  const { error } = await supabase.storage.from(THUMBNAIL_BUCKET).upload(path, blob, {
    upsert: true,
    contentType: blob.type || "image/png",
    cacheControl: "3600",
  });
  if (error) throw dbError(error, "Could not upload the thumbnail.");
  const { data } = supabase.storage.from(THUMBNAIL_BUCKET).getPublicUrl(path);
  // Cache-busting query so a card never shows the previous picture.
  return `${data.publicUrl}?v=${Date.now()}`;
}

export async function uploadOriginalImage(userId, projectId, blob, fileName) {
  const supabase = currentClient();
  const extension = /\.(png|jpe?g|webp)$/i.exec(fileName || "")?.[1] || "png";
  const path = `${userId}/${projectId}/source-${Date.now()}.${extension}`;
  const { error } = await supabase.storage.from(IMAGE_BUCKET).upload(path, blob, {
    contentType: blob.type || `image/${extension === "jpg" ? "jpeg" : extension}`,
    cacheControl: "3600",
  });
  if (error) throw dbError(error, "Could not upload the source image.");
  return path;
}

/** Private bucket: a short-lived signed URL for the uploaded sketch. */
export async function getOriginalImageUrl(path, expiresIn = 3600) {
  const supabase = currentClient();
  const { data, error } = await supabase.storage.from(IMAGE_BUCKET).createSignedUrl(path, expiresIn);
  if (error) throw dbError(error, "Could not open the source image.");
  return data.signedUrl;
}

// --------------------------------------------------------------- versions --

export async function listVersions(diagramId) {
  const supabase = currentClient();
  const { data, error } = await supabase
    .from("diagram_versions")
    .select("id, diagram_id, version_number, diagram_json, created_at")
    .eq("diagram_id", diagramId)
    .order("version_number", { ascending: false })
    .limit(50);
  if (error) throw dbError(error, "Could not load version history.");
  return data || [];
}

export async function createVersion(diagramId, diagramJson) {
  const supabase = currentClient();
  const { data, error } = await supabase
    .from("diagram_versions")
    .select("version_number")
    .eq("diagram_id", diagramId)
    .order("version_number", { ascending: false })
    .limit(1);
  if (error) throw dbError(error, "Could not read the version number.");
  let next = (data?.[0]?.version_number || 0) + 1;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { data: inserted, error: insertError } = await supabase
      .from("diagram_versions")
      .insert({ diagram_id: diagramId, version_number: next, diagram_json: diagramJson })
      .select("id, diagram_id, version_number, diagram_json, created_at")
      .single();
    if (!insertError) return inserted;
    // A concurrent save took the number: try the next one once.
    if (insertError.code !== "23505") throw dbError(insertError, "Could not save this version.");
    next += 1;
  }
  throw new Error("Could not save this version — please try again.");
}

// ------------------------------------------------------------------ open ---

const LAST_PAGE_PREFIX = "smartsketch.lastPage.";

export function readLastPage(projectId) {
  try {
    return window.localStorage.getItem(`${LAST_PAGE_PREFIX}${projectId}`) || null;
  } catch {
    return null;
  }
}

export function writeLastPage(projectId, pageId) {
  try {
    if (pageId) window.localStorage.setItem(`${LAST_PAGE_PREFIX}${projectId}`, pageId);
  } catch {
    // Preference only: the first page opens instead.
  }
}

function pageDiagram(row) {
  const json = row?.diagram_json && typeof row.diagram_json === "object" ? row.diagram_json : {};
  const type = json.diagram_type || row?.diagram_type || "flowchart";
  return {
    ...emptyDiagram(type),
    ...json,
    diagram_type: type,
    meta: { ...(json.meta || {}) },
  };
}

/**
 * Turn database rows into the multipage document the editor already uses.
 * Electron-free and pure enough to be checked in `scripts/`.
 */
export function documentInputFromProject(project) {
  const rows = sortDiagrams(project?.diagrams);
  return {
    format: "sketchcanvas.document",
    version: 2,
    name: project?.project_name || "Untitled project",
    activePageId: rows[0]?.id,
    pages: rows.map((row) => ({
      id: row.id,
      name: row.diagram_name || "Page 1",
      diagram: pageDiagram(row),
    })),
  };
}

/**
 * Load a project into the existing editor store and return the pages ↔ rows
 * mapping the saver needs. The caller renders the untouched `App` component.
 */
export async function loadProjectForEditor(projectId) {
  if (!isSupabaseConfigured) return { ok: false, error: SETUP_MESSAGE };

  const project = await getProject(projectId);
  if (!project) {
    return { ok: false, error: "That project does not exist, or it belongs to another account." };
  }

  const rows = sortDiagrams(project.diagrams);
  if (!rows.length) {
    return { ok: false, error: "That project has no pages yet." };
  }

  const parsed = parseDocument(documentInputFromProject(project));
  if (!parsed.ok) return { ok: false, error: parsed.error };

  const lastPage = readLastPage(project.id);
  if (lastPage && parsed.document.pages.some((page) => page.id === lastPage)) {
    parsed.document.activePageId = lastPage;
  }

  useDiagramStore.getState().loadDocument(parsed.document);

  const pageRows = {};
  parsed.document.pages.forEach((page, index) => {
    const row = rows[index];
    if (row) pageRows[page.id] = { rowId: row.id, updatedAt: row.updated_at };
  });

  return {
    ok: true,
    project: { id: project.id, name: project.project_name, description: project.description || "" },
    pageRows,
    warnings: parsed.warnings,
  };
}
