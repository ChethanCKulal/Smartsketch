import { useEffect, useMemo, useRef, useState } from "react";
import { DIAGRAM_TYPES } from "../schema/canonical";
import { useAuthStore } from "../state/authStore";
import { useUiStore } from "../state/uiStore";
import { navigate } from "../routing/router";
import {
  createProject,
  deleteDiagram,
  deleteProject,
  duplicateProject,
  listProjects,
  renameProject,
} from "../services/projects";
import ConfirmDialog from "../components/Dialogs/ConfirmDialog";
import { MoonIcon, SunIcon } from "./HomeArt";
import "./landing.css";
import "./dashboard.css";

/**
 * The Canva-style workspace dashboard.
 *
 * Reads only the signed-in user's projects — Row Level Security enforces that
 * in the database as well, so a crafted request cannot read another account's
 * diagrams. Every card action maps to one small service call; opening a card
 * routes to the existing editor mounted on that project.
 */

const SORT_OPTIONS = [
  { id: "updated", label: "Last modified" },
  { id: "name", label: "Name (A–Z)" },
  { id: "created", label: "Newest first" },
];

const VIEW_KEY = "smartsketch.dashboard.view";
const SORT_KEY = "smartsketch.dashboard.sort";

function readPref(key, fallback) {
  try {
    return window.localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function writePref(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // A preference only.
  }
}

function timeAgo(value) {
  if (!value) return "just now";
  const date = new Date(value);
  const seconds = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function typeLabel(id) {
  return DIAGRAM_TYPES.find((type) => type.id === id)?.label || id || "Diagram";
}

function shortGlyph(id) {
  return (
    { flowchart: "FC", uml: "UML", er: "ER", dfd: "DFD" }[id] || "DG"
  );
}

export default function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);
  const updateFullName = useAuthStore((s) => s.updateFullName);
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);

  const [projects, setProjects] = useState([]);
  const [status, setStatus] = useState("loading"); // loading | ready | error
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState(() => readPref(SORT_KEY, "updated"));
  const [view, setView] = useState(() => readPref(VIEW_KEY, "grid"));
  const [dialog, setDialog] = useState(null); // { kind, project? }
  const [pendingDelete, setPendingDelete] = useState(null);
  const [pendingPageDelete, setPendingPageDelete] = useState(null);
  const [busy, setBusy] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileDialogOpen, setProfileDialogOpen] = useState(false);
  const profileRef = useRef(null);

  const load = async () => {
    setStatus("loading");
    setError("");
    try {
      setProjects(await listProjects());
      setStatus("ready");
    } catch (err) {
      setError(err.message || "Could not load your projects.");
      setStatus("error");
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!profileOpen) return undefined;
    const onDown = (event) => {
      if (profileRef.current && !profileRef.current.contains(event.target)) setProfileOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [profileOpen]);

  const changeSort = (value) => {
    setSort(value);
    writePref(SORT_KEY, value);
  };

  const changeView = (value) => {
    setView(value);
    writePref(VIEW_KEY, value);
  };

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? projects.filter(
          (project) =>
            project.name.toLowerCase().includes(needle) ||
            String(project.description || "").toLowerCase().includes(needle)
        )
      : projects;
    const sorted = [...filtered];
    if (sort === "name") sorted.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "created") sorted.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    else sorted.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    return sorted;
  }, [projects, query, sort]);

  const recent = useMemo(
    () =>
      [...projects]
        .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
        .slice(0, 6),
    [projects]
  );

  const openProject = (project) => navigate(`/projects/${project.id}`);

  const handleCreate = async ({ name, diagramType }) => {
    setBusy(true);
    setActionError("");
    try {
      const project = await createProject({ name, diagramType });
      setDialog(null);
      navigate(`/projects/${project.id}`);
    } catch (err) {
      setActionError(err.message || "Could not create the project.");
    } finally {
      setBusy(false);
    }
  };

  const handleRename = async ({ name }) => {
    if (!dialog?.project) return;
    setBusy(true);
    setActionError("");
    try {
      const projectName = await renameProject(dialog.project.id, name);
      setProjects((list) =>
        list.map((item) => (item.id === dialog.project.id ? { ...item, name: projectName } : item))
      );
      setDialog(null);
    } catch (err) {
      setActionError(err.message || "Could not rename the project.");
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicate = async ({ name }) => {
    if (!dialog?.project) return;
    setBusy(true);
    setActionError("");
    try {
      const copy = await duplicateProject(dialog.project.id, name);
      setProjects((list) => [copy, ...list]);
      setDialog(null);
    } catch (err) {
      setActionError(err.message || "Could not duplicate the project.");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    setBusy(true);
    setActionError("");
    try {
      await deleteProject(pendingDelete);
      setProjects((list) => list.filter((item) => item.id !== pendingDelete.id));
      setPendingDelete(null);
    } catch (err) {
      setActionError(err.message || "Could not delete the project.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePage = async () => {
    if (!pendingPageDelete) return;
    setBusy(true);
    setActionError("");
    try {
      await deleteDiagram(pendingPageDelete.project.id, pendingPageDelete.page.id);
      setProjects((list) => list.map((item) => item.id === pendingPageDelete.project.id
        ? { ...item, diagrams: item.diagrams.filter((page) => page.id !== pendingPageDelete.page.id), pageCount: item.pageCount - 1 }
        : item
      ));
      setPendingPageDelete(null);
    } catch (err) {
      setActionError(err.message || "Could not delete the page.");
    } finally {
      setBusy(false);
    }
  };

  const firstName = (user?.name || "").split(/\s+/)[0] || "there";
  const searchActive = Boolean(query.trim());

  return (
    <div className="db-shell">
      <header className="db-nav">
        <div className="db-nav-inner">
          <a className="lp-brand" href="#/" aria-label="SmartSketch home">
            <span className="brand-mark" aria-hidden="true" />
            <span className="lp-brand-text">
              Smart<span>Sketch</span>
            </span>
          </a>

          <label className="db-search">
            <SearchIcon />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search your projects"
              aria-label="Search projects"
            />
          </label>

          <div className="db-nav-actions">
            <button
              type="button"
              className="lp-icon-btn"
              onClick={toggleTheme}
              title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            >
              {theme === "dark" ? <SunIcon /> : <MoonIcon />}
            </button>

            <button type="button" className="lp-btn lp-btn-primary" onClick={() => setDialog({ kind: "create" })}>
              <PlusIcon />
              New diagram
            </button>

            <div className="db-profile" ref={profileRef}>
              <button
                type="button"
                className="db-avatar-btn"
                aria-haspopup="menu"
                aria-expanded={profileOpen}
                onClick={() => setProfileOpen((open) => !open)}
                title={user?.name}
              >
                <span aria-hidden="true">{user?.initials || "?"}</span>
              </button>
              {profileOpen ? (
                <div className="db-menu db-menu-profile" role="menu">
                  <div className="db-profile-info">
                    <strong>{user?.name}</strong>
                    <span>{user?.email}</span>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileOpen(false);
                      setProfileDialogOpen(true);
                    }}
                  >
                    Edit profile
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileOpen(false);
                      navigate("/editor");
                    }}
                  >
                    Open the editor
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="danger"
                    onClick={() => {
                      setProfileOpen(false);
                      signOut();
                    }}
                  >
                    Log out
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      <main className="db-main">
        <section className="db-hero">
          <div>
            <span className="db-eyebrow">Your workspace</span>
            <h1>Welcome back, {firstName}</h1>
            <p>
              {projects.length
                ? `${projects.length} project${projects.length === 1 ? "" : "s"} saved to your account. Everything autosaves as you edit.`
                : "Start a diagram, or upload a sketch and let recognition build it for you."}
            </p>
          </div>
          <button type="button" className="lp-btn lp-btn-primary lp-btn-lg" onClick={() => setDialog({ kind: "create" })}>
            <PlusIcon />
            Create New Diagram
          </button>
        </section>

        {actionError ? (
          <div className="db-banner error" role="alert">
            {actionError}
            <button type="button" onClick={() => setActionError("")} aria-label="Dismiss">
              ×
            </button>
          </div>
        ) : null}

        {status === "error" ? (
          <div className="db-banner error" role="alert">
            {error}
            <button type="button" className="lp-btn lp-btn-ghost" onClick={load}>
              Retry
            </button>
          </div>
        ) : null}

        {status === "loading" ? (
          <div className="db-skeletons" aria-busy="true" aria-label="Loading projects">
            {Array.from({ length: 6 }).map((_, index) => (
              <div className="db-skeleton" key={index} />
            ))}
          </div>
        ) : null}

        {status === "ready" ? (
          <>
            {!searchActive && recent.length ? (
              <section className="db-section" aria-labelledby="db-recent">
                <div className="db-section-head">
                  <h2 id="db-recent">Recent projects</h2>
                  <span className="db-count">{recent.length} shown</span>
                </div>
                <div className="db-grid">
                  {recent.map((project) => (
                    <ProjectCard
                      key={`recent-${project.id}`}
                      project={project}
                      view="grid"
                      onOpen={openProject}
                      onRename={(item) => setDialog({ kind: "rename", project: item })}
                      onDuplicate={(item) => setDialog({ kind: "duplicate", project: item })}
                      onDelete={setPendingDelete}
                      onDeletePage={(project, page) => setPendingPageDelete({ project, page })}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            <section className="db-section" aria-labelledby="db-all">
              <div className="db-section-head">
                <h2 id="db-all">{searchActive ? `Results for “${query.trim()}”` : "All projects"}</h2>
                <div className="db-controls">
                  <span className="db-count">
                    {visible.length} project{visible.length === 1 ? "" : "s"}
                  </span>
                  <label className="db-sort">
                    <span>Sort</span>
                    <select value={sort} onChange={(event) => changeSort(event.target.value)}>
                      {SORT_OPTIONS.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="db-view-toggle" role="group" aria-label="Project layout">
                    <button
                      type="button"
                      className={view === "grid" ? "active" : ""}
                      aria-pressed={view === "grid"}
                      title="Grid view"
                      onClick={() => changeView("grid")}
                    >
                      <GridIcon />
                    </button>
                    <button
                      type="button"
                      className={view === "list" ? "active" : ""}
                      aria-pressed={view === "list"}
                      title="List view"
                      onClick={() => changeView("list")}
                    >
                      <ListIcon />
                    </button>
                  </div>
                </div>
              </div>

              {visible.length ? (
                <div className={`db-grid ${view === "list" ? "is-list" : ""}`}>
                  {visible.map((project) => (
                    <ProjectCard
                      key={project.id}
                      project={project}
                      view={view}
                      onOpen={openProject}
                      onRename={(item) => setDialog({ kind: "rename", project: item })}
                      onDuplicate={(item) => setDialog({ kind: "duplicate", project: item })}
                      onDelete={setPendingDelete}
                      onDeletePage={(project, page) => setPendingPageDelete({ project, page })}
                    />
                  ))}
                </div>
              ) : (
                <div className="db-empty">
                  <span className="db-empty-art" aria-hidden="true">
                    <svg viewBox="0 0 120 80" width="140" height="94">
                      <rect x="10" y="12" width="68" height="50" rx="8" className="db-art-card" />
                      <rect x="42" y="26" width="68" height="50" rx="8" className="db-art-card front" />
                      <path d="M56 42h40M56 52h28M56 62h34" className="db-art-line" />
                    </svg>
                  </span>
                  <h3>{searchActive ? "No matching projects" : "Your first diagram is one click away"}</h3>
                  <p>
                    {searchActive
                      ? "Try a different name, or clear the search to see everything."
                      : "Create a project to save diagrams to your account with autosave, thumbnails and version history."}
                  </p>
                  {searchActive ? (
                    <button type="button" className="lp-btn lp-btn-ghost" onClick={() => setQuery("")}>
                      Clear search
                    </button>
                  ) : (
                    <button type="button" className="lp-btn lp-btn-primary" onClick={() => setDialog({ kind: "create" })}>
                      <PlusIcon />
                      Create New Diagram
                    </button>
                  )}
                </div>
              )}
            </section>
          </>
        ) : null}
      </main>

      <NameDialog
        open={Boolean(dialog)}
        kind={dialog?.kind}
        initialName={dialog?.project?.name || ""}
        initialType={dialog?.project?.diagramType || "flowchart"}
        busy={busy}
        onCancel={() => setDialog(null)}
        onSubmit={
          dialog?.kind === "rename"
            ? handleRename
            : dialog?.kind === "duplicate"
              ? handleDuplicate
              : handleCreate
        }
      />

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete this project?"
        confirmLabel={busy ? "Deleting…" : "Delete project"}
        danger
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleDelete}
      >
        <p>
          “{pendingDelete?.name}” and all of its pages, versions, thumbnails and uploaded sketches
          are removed. This cannot be undone.
        </p>
      </ConfirmDialog>
      <PageDeleteDialog
        pending={pendingPageDelete}
        busy={busy}
        onCancel={() => setPendingPageDelete(null)}
        onConfirm={handleDeletePage}
      />
      <EditProfileDialog
        open={profileDialogOpen}
        user={user}
        onSave={updateFullName}
        onClose={() => setProfileDialogOpen(false)}
      />
    </div>
  );
}

function EditProfileDialog({ open, user, onSave, onClose }) {
  const [name, setName] = useState(user?.name || "");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setName(user?.name || "");
      setError("");
      setSaved("");
    }
  }, [open, user?.name]);

  if (!open) return null;

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSaved("");
    const result = await onSave(name);
    if (!result?.ok) setError(result?.error || "Could not update your profile.");
    else setSaved("Profile updated successfully.");
    setBusy(false);
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <form className="modal modal-narrow" role="dialog" aria-modal="true" aria-labelledby="profile-title" onSubmit={submit}>
        <h2 id="profile-title">Edit profile</h2>
        <p className="profile-dialog-help">Update the display name shown across your SmartSketch workspace.</p>
        <label className="dialog-field">Display name
          <input value={name} onChange={(event) => setName(event.target.value)} autoFocus maxLength={80} />
        </label>
        <label className="dialog-field">Email
          <input value={user?.email || ""} readOnly />
        </label>
        {error ? <p className="dialog-error" role="alert">{error}</p> : null}
        {saved ? <p className="dialog-success" role="status">{saved}</p> : null}
        <div className="modal-actions">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
        </div>
      </form>
    </div>
  );
}

function ProjectCard({ project, view, onOpen, onRename, onDuplicate, onDelete, onDeletePage }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [menuOpen]);

  return (
    <article className={`db-card ${view === "list" ? "is-list" : ""}`}>
      <button
        type="button"
        className="db-card-thumb"
        onClick={() => onOpen(project)}
        aria-label={`Open ${project.name}`}
      >
        {project.thumbnailUrl ? (
          <img src={project.thumbnailUrl} alt="" loading="lazy" />
        ) : (
          <span className={`db-card-glyph type-${project.diagramType}`}>{shortGlyph(project.diagramType)}</span>
        )}
      </button>

      <div className="db-card-body">
        <h3 title={project.name}>{project.name}</h3>
        <div className="db-card-meta">
          <span className={`db-type-pill type-${project.diagramType}`}>{typeLabel(project.diagramType)}</span>
          <span>
            {project.pageCount} page{project.pageCount === 1 ? "" : "s"}
          </span>
          <span title={project.updatedAt ? new Date(project.updatedAt).toLocaleString() : ""}>
            Edited {timeAgo(project.updatedAt)}
          </span>
        </div>
      </div>

      <div className="db-card-actions" ref={menuRef}>
        <button type="button" className="lp-btn lp-btn-ghost db-open-btn" onClick={() => onOpen(project)}>
          Open
        </button>
        <button
          type="button"
          className="db-icon-btn"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label={`Actions for ${project.name}`}
          onClick={() => setMenuOpen((open) => !open)}
        >
          ⋯
        </button>
        {menuOpen ? (
          <div className="db-menu" role="menu">
            <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onOpen(project); }}>
              Open
            </button>
            <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onRename(project); }}>
              Rename
            </button>
            <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onDuplicate(project); }}>
              Duplicate
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={project.pageCount <= 1}
              title={project.pageCount <= 1 ? "A project needs at least one page" : "Delete a page from this project"}
              onClick={() => { setMenuOpen(false); onDeletePage(project, project.diagrams[0]); }}
            >
              Delete a page…
            </button>
            <button
              type="button"
              role="menuitem"
              className="danger"
              onClick={() => { setMenuOpen(false); onDelete(project); }}
            >
              Delete
            </button>
          </div>
        ) : null}
      </div>
    </article>
  );
}

function PageDeleteDialog({ pending, busy, onCancel, onConfirm }) {
  const [pageId, setPageId] = useState("");

  useEffect(() => {
    setPageId(pending?.project?.diagrams?.[0]?.id || "");
  }, [pending]);

  if (!pending) return null;
  const page = pending.project.diagrams.find((item) => item.id === pageId) || pending.project.diagrams[0];

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onCancel()}>
      <div className="modal modal-narrow" role="dialog" aria-modal="true" aria-labelledby="page-delete-title">
        <h2 id="page-delete-title">Delete a page?</h2>
        <div className="db-dialog-body">
          <p className="profile-dialog-help">Choose a page to remove from “{pending.project.name}”. The project must keep at least one page.</p>
          <label className="db-field">
            Page
            <select value={pageId} onChange={(event) => setPageId(event.target.value)}>
              {pending.project.diagrams.map((item) => <option key={item.id} value={item.id}>{item.diagram_name || "Untitled page"}</option>)}
            </select>
          </label>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn-primary danger" disabled={busy || pending.project.pageCount <= 1} onClick={onConfirm}>
            {busy ? "Deleting…" : `Delete ${page?.diagram_name || "page"}`}
          </button>
        </div>
      </div>
    </div>
  );
}

function NameDialog({ open, kind, initialName, initialType, busy, onCancel, onSubmit }) {
  const [name, setName] = useState(initialName);
  const [diagramType, setDiagramType] = useState(initialType);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setName(kind === "duplicate" ? `${initialName} copy` : initialName || "");
    setDiagramType(initialType || "flowchart");
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open, kind, initialName, initialType]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;

  const title =
    kind === "rename" ? "Rename project" : kind === "duplicate" ? "Duplicate project" : "New diagram";

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <form
        className="modal modal-narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby="db-dialog-title"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          onSubmit(kind === "create" ? { name, diagramType } : { name });
        }}
      >
        <h2 id="db-dialog-title">{title}</h2>
        <div className="db-dialog-body">
          <label className="db-field">
            Project name
            <input
              ref={inputRef}
              type="text"
              value={name}
              maxLength={120}
              onChange={(event) => setName(event.target.value)}
              placeholder="Untitled project"
              required
            />
          </label>
          {kind === "create" ? (
            <label className="db-field">
              Diagram type
              <select value={diagramType} onChange={(event) => setDiagramType(event.target.value)}>
                {DIAGRAM_TYPES.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !name.trim()}>
            {busy ? "Working…" : kind === "create" ? "Create and open" : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
      <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <line x1="12.6" y1="12.6" x2="17" y2="17" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
      <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

function GridIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
      <rect x="2" y="2" width="5" height="5" rx="1" fill="currentColor" />
      <rect x="9" y="2" width="5" height="5" rx="1" fill="currentColor" />
      <rect x="2" y="9" width="5" height="5" rx="1" fill="currentColor" />
      <rect x="9" y="9" width="5" height="5" rx="1" fill="currentColor" />
    </svg>
  );
}

function ListIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
      <rect x="2" y="3" width="12" height="2.4" rx="1.2" fill="currentColor" />
      <rect x="2" y="7" width="12" height="2.4" rx="1.2" fill="currentColor" />
      <rect x="2" y="11" width="12" height="2.4" rx="1.2" fill="currentColor" />
    </svg>
  );
}
