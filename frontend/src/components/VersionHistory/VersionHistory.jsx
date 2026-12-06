import { useEffect, useState } from "react";
import { useDiagramStore } from "../../state/diagramStore";
import { useProjectStore } from "../../state/projectStore";
import ConfirmDialog from "../Dialogs/ConfirmDialog";

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function countsFor(version) {
  const nodes = version?.diagram_json?.nodes?.length || 0;
  const edges = version?.diagram_json?.edges?.length || 0;
  return `${nodes} shape${nodes === 1 ? "" : "s"} · ${edges} connector${edges === 1 ? "" : "s"}`;
}

/**
 * Version history for the page currently open. A snapshot is written by every
 * save — the toolbar Save, Ctrl+S, and this dialog's button — plus once per
 * five minutes of editing, so the list stays meaningful instead of one entry
 * per canvas movement.
 */
export default function VersionHistory({ open, onClose }) {
  const project = useProjectStore((s) => s.project);
  const versions = useProjectStore((s) => s.versions);
  const loading = useProjectStore((s) => s.versionsLoading);
  const error = useProjectStore((s) => s.versionsError);
  const loadVersions = useProjectStore((s) => s.loadVersions);
  const saveVersion = useProjectStore((s) => s.saveVersion);
  const restoreVersion = useProjectStore((s) => s.restoreVersion);
  const pageName = useDiagramStore((s) => s.document.pages.find((p) => p.id === s.activePageId)?.name);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [pendingRestore, setPendingRestore] = useState(null);

  useEffect(() => {
    if (!open) return;
    setNotice(null);
    setPendingRestore(null);
    loadVersions();
  }, [open, loadVersions]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSave = async () => {
    setBusy(true);
    const result = await saveVersion();
    setBusy(false);
    setNotice(
      result.ok
        ? {
            kind: "ok",
            text: result.created
              ? "Version saved."
              : "Nothing changed since the last version — this page is already up to date.",
          }
        : { kind: "error", text: result.error || "Could not save a version." }
    );
  };

  const handleRestore = async () => {
    if (!pendingRestore) return;
    setBusy(true);
    const result = await restoreVersion(pendingRestore);
    setBusy(false);
    setPendingRestore(null);
    setNotice(
      result.ok
        ? { kind: "ok", text: "Restored. Undo (Ctrl+Z) still takes you back." }
        : { kind: "error", text: result.error || "Could not restore that version." }
    );
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal vh-modal" role="dialog" aria-modal="true" aria-labelledby="vh-title">
        <div className="vh-head">
          <div>
            <h2 id="vh-title">Version history</h2>
            <p className="vh-sub">
              {project ? `${project.name}${pageName ? ` · ${pageName}` : ""}` : "No project open"}
            </p>
          </div>
          <button type="button" className="btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="vh-actions">
          <button
            type="button"
            className="btn-primary"
            onClick={handleSave}
            disabled={busy || !project}
            title="Save the project now and record a version"
          >
            {busy ? "Working…" : "Save now"}
          </button>
          <button type="button" className="btn-ghost" onClick={loadVersions} disabled={loading || !project}>
            Refresh
          </button>
        </div>

        {notice ? <p className={`vh-notice ${notice.kind}`}>{notice.text}</p> : null}
        {error ? <p className="vh-notice error">{error}</p> : null}

        <div className="vh-list">
          {loading ? <p className="vh-empty">Loading versions…</p> : null}
          {!loading && !versions.length ? (
            <p className="vh-empty">
              No versions yet. A version is saved every time you save (Save or Ctrl+S), and
              automatically while editing (at most one every five minutes).
            </p>
          ) : null}
          {versions.map((version) => (
            <div className="vh-item" key={version.id}>
              <div>
                <strong>Version {version.version_number}</strong>
                <span className="vh-meta">
                  {formatDate(version.created_at)} · {countsFor(version)}
                </span>
              </div>
              <button
                type="button"
                className="btn-ghost"
                disabled={busy}
                onClick={() => setPendingRestore(version)}
              >
                Restore
              </button>
            </div>
          ))}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingRestore)}
        title={`Restore version ${pendingRestore?.version_number ?? ""}?`}
        confirmLabel="Restore"
        onCancel={() => setPendingRestore(null)}
        onConfirm={handleRestore}
      >
        <p>
          The page is replaced with that snapshot. Your current state is saved as a version first,
          and Ctrl+Z still undoes the restore.
        </p>
      </ConfirmDialog>
    </div>
  );
}
