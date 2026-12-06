import { useEffect, useState } from "react";
import App from "../App";
import { loadProjectForEditor } from "../services/projects";
import { useProjectStore } from "../state/projectStore";
import { useDiagramStore } from "../state/diagramStore";
import { navigate } from "../routing/router";
import "./dashboard.css";

/**
 * Mounts the existing editor on a cloud project.
 *
 * The project's pages are fetched, sanitised through the same parser a JSON
 * file goes through, and handed to the unchanged diagram store. The editor
 * component below is the original `App` — this wrapper only loads and releases
 * the project around it.
 */
export default function ProjectEditor({ projectId }) {
  const attach = useProjectStore((s) => s.attach);
  const [state, setState] = useState({ status: "loading", error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading", error: null });

    (async () => {
      try {
        const result = await loadProjectForEditor(projectId);
        if (cancelled) return;
        if (!result.ok) {
          setState({ status: "error", error: result.error });
          return;
        }
        attach({ project: result.project, pageRows: result.pageRows });
        setState({ status: "ready", error: null });
      } catch (error) {
        if (cancelled) return;
        setState({ status: "error", error: error?.message || "Could not open this project." });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [projectId, attach, attempt]);

  // Leaving the project flushes the last edits and releases the cloud binding,
  // so the anonymous editor mounted later can never save into this project.
  useEffect(
    () => () => {
      const store = useProjectStore.getState();
      if (store.project?.id === projectId) {
        store.saveNow({ thumbnail: false });
        store.detach();
      }
    },
    [projectId]
  );

  if (state.status === "loading") {
    return (
      <div className="db-splash" aria-busy="true">
        <div className="db-spinner" />
        <h1>Opening your project…</h1>
        <p>Loading every page and its saved React Flow state.</p>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="db-splash">
        <div className="db-splash-card">
          <h1>Could not open this project</h1>
          <p>{state.error}</p>
          <div className="db-splash-actions">
            <button type="button" className="lp-btn lp-btn-primary" onClick={() => navigate("/dashboard")}>
              Back to dashboard
            </button>
            <button
              type="button"
              className="lp-btn lp-btn-ghost"
              onClick={() => {
                useDiagramStore.getState().newDocument("flowchart");
                setAttempt((value) => value + 1);
              }}
            >
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <App />;
}
