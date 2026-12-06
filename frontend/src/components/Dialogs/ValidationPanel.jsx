import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Lightbulb,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { useDiagramStore } from "../../state/diagramStore";
import { requestValidation } from "../../services/api";
import ConfirmDialog from "./ConfirmDialog";

/**
 * Validation results for the active page.
 *
 * Errors, warnings and suggestions are reported separately. Safe structural
 * fixes are applied in one click; corrections that change the diagram's content
 * are listed first and only applied after confirmation. Every application loads
 * the corrected diagram through the store's normal load command, so it is one
 * undo step and the cloud autosave sees it like any other edit.
 */

const SEVERITIES = [
  {
    key: "errors",
    label: "Errors",
    icon: AlertTriangle,
    tone: "error",
    empty: "No structural errors.",
  },
  {
    key: "warnings",
    label: "Warnings",
    icon: Info,
    tone: "warn",
    empty: "No warnings.",
  },
  {
    key: "suggestions",
    label: "Suggestions",
    icon: Lightbulb,
    tone: "suggestion",
    empty: "No suggestions.",
  },
];

/** Status-bar wording for a validation response. */
function announce(data, setStatus) {
  const summary = data.summary || {};
  if ((data.applied || []).length) {
    setStatus(
      `Validation: ${data.applied.length} correction${data.applied.length === 1 ? "" : "s"} applied · ` +
        `${summary.errors || 0} error${summary.errors === 1 ? "" : "s"} remaining.`,
      summary.errors ? "warn" : "ok"
    );
    return;
  }
  setStatus(
    data.ok
      ? `Validation: no errors, ${summary.warnings || 0} warning${summary.warnings === 1 ? "" : "s"}.`
      : `Validation: ${summary.errors} error${summary.errors === 1 ? "" : "s"} found.`,
    data.ok ? "ok" : "warn"
  );
}

export default function ValidationPanel({ open, onClose }) {
  const diagram = useDiagramStore((s) => s.diagram);
  const loadDiagram = useDiagramStore((s) => s.loadDiagram);
  const setAppStatus = useDiagramStore((s) => s.setStatus);

  const [report, setReport] = useState(null);
  const [phase, setPhase] = useState("idle"); // idle | loading | ready | error
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState([]);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const run = useCallback(
    async (apply) => {
      if (!diagram) return;
      const working = apply && apply !== "none" ? "apply" : "check";
      if (working === "apply") setBusy(true);
      else setPhase("loading");
      setError("");
      try {
        const data = await requestValidation({ diagram, apply });
        setReport(data);
        setPhase("ready");
        if (data.corrected && apply && apply !== "none") {
          // Applying corrections is an explicit choice on this very diagram;
          // asking "replace it?" again here would be a second confirmation.
          const result = loadDiagram(data.corrected, { confirmed: true });
          if (!result?.ok) {
            setError(result?.error || "The corrected diagram could not be loaded.");
          } else {
            setApplied(data.applied || []);
            setPhase("ready");
            announce(data, setAppStatus);
            window.setTimeout(() => window.__scFit?.({ padding: 0.2 }), 120);
          }
        } else {
          setApplied([]);
        }
      } catch (err) {
        setPhase("error");
        setError(err.message || "Could not validate the diagram.");
      } finally {
        setBusy(false);
      }
    },
    [diagram, loadDiagram, setAppStatus]
  );

  useEffect(() => {
    if (!open) return;
    setReport(null);
    setApplied([]);
    setError("");
    run("none");
    // Only re-check when the panel opens; edits inside the panel revalidate
    // explicitly, so a half-typed change does not fire a request per keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const fixes = report?.fixes || [];
  const safeFixes = fixes.filter((fix) => fix.safe);
  const confirmFixes = fixes.filter((fix) => !fix.safe);
  const summary = report?.summary || {};
  const total = (summary.errors || 0) + (summary.warnings || 0) + (summary.suggestions || 0);

  return (
    <>
      <div
        className="modal-backdrop"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <div
          className="modal vp-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vp-title"
        >
          <div className="vp-head">
            <div>
              <h2 id="vp-title">
                <ShieldCheck size={18} aria-hidden="true" />
                Diagram validation
              </h2>
              <p>
                Checks the active page only. Corrections use the normal load command, so
                Ctrl+Z undoes them.
              </p>
            </div>
            <button type="button" className="vp-close" onClick={onClose} aria-label="Close validation">
              ×
            </button>
          </div>

          {phase === "loading" ? (
            <div className="vp-state" aria-busy="true">
              <span className="vp-spinner" />
              Checking the diagram…
            </div>
          ) : null}

          {phase === "error" ? (
            <div className="vp-state error" role="alert">
              {error}
              <button type="button" className="btn-ghost" onClick={() => run("none")}>
                Retry
              </button>
            </div>
          ) : null}

          {report && phase === "ready" ? (
            <>
              <div className="vp-summary">
                <span className="vp-chip error">{summary.errors || 0} errors</span>
                <span className="vp-chip warn">{summary.warnings || 0} warnings</span>
                <span className="vp-chip suggestion">{summary.suggestions || 0} suggestions</span>
                {total === 0 ? (
                  <span className="vp-clean">
                    <CheckCircle2 size={15} aria-hidden="true" /> The diagram is clean.
                  </span>
                ) : null}
              </div>

              {applied.length ? (
                <div className="vp-applied" role="status">
                  <Wrench size={14} aria-hidden="true" />
                  Applied {applied.length} correction{applied.length === 1 ? "" : "s"}.
                </div>
              ) : null}

              <div className="vp-sections">
                {SEVERITIES.map(({ key, label, icon: Icon, tone, empty }) => (
                  <section key={key} className={`vp-section ${tone}`}>
                    <h3>
                      <Icon size={15} aria-hidden="true" />
                      {label}
                      <span className="vp-count">{report[key]?.length || 0}</span>
                    </h3>
                    {report[key]?.length ? (
                      <ul>
                        {report[key].map((issue, index) => (
                          <li key={`${issue.code}-${index}`}>{issue.message}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="vp-none">{empty}</p>
                    )}
                  </section>
                ))}
              </div>

              {fixes.length ? (
                <div className="vp-fixes">
                  <h3>
                    <Wrench size={15} aria-hidden="true" /> Automatic corrections
                  </h3>
                  <ul>
                    {fixes.map((fix) => (
                      <li key={fix.id}>
                        <span className={`vp-fix-tag ${fix.safe ? "safe" : "confirm"}`}>
                          {fix.safe ? "Safe" : "Needs confirmation"}
                        </span>
                        {fix.description}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => run("none")}
                  disabled={busy}
                >
                  <RefreshCw size={14} aria-hidden="true" /> Revalidate
                </button>
                {safeFixes.length ? (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => run("safe")}
                    disabled={busy}
                  >
                    {busy ? "Applying…" : "Apply safe fixes"}
                  </button>
                ) : null}
                {confirmFixes.length ? (
                  <button
                    type="button"
                    className="btn-ghost danger"
                    onClick={() => setConfirmOpen(true)}
                    disabled={busy}
                  >
                    Apply other fixes…
                  </button>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Apply corrections that change the diagram?"
        confirmLabel="Apply corrections"
        danger
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          run("confirmed");
        }}
      >
        <p>These corrections remove or replace existing content:</p>
        <ul>
          {confirmFixes.map((fix) => (
            <li key={fix.id}>{fix.description}</li>
          ))}
        </ul>
        <p>No shapes, relationships or attributes are invented. You can undo this with Ctrl+Z.</p>
      </ConfirmDialog>
    </>
  );
}
