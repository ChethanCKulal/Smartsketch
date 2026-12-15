import { useEffect, useMemo } from "react";
import App from "./App";
import HomePage from "./pages/HomePage";
import AuthPage from "./pages/AuthPage";
import DashboardPage from "./pages/DashboardPage";
import ProjectEditor from "./pages/ProjectEditor";
import { navigate, useRoute } from "./routing/router";
import { useAuthStore } from "./state/authStore";
import { useDiagramStore } from "./state/diagramStore";
import { documentSnapshot } from "./schema/document";
import { DIAGRAM_TYPES } from "./schema/canonical";
import { templateById, templateDiagram } from "./templates/templates";
import "./pages/dashboard.css";

/**
 * Route table. The homepage, the auth pages, the dashboard, cloud projects and
 * the existing editor are peers; the editor is the untouched `App` component.
 *
 *   #/login  #/register  #/reset-password  #/dashboard
 *   #/projects/:projectId   (protected, editor mounted on that project)
 *   #/editor                (the anonymous editor, as before)
 */

/**
 * Opening the editor from a homepage card asks for a specific diagram type
 * (and usually a fresh document). Unsaved work is never thrown away silently:
 * if the open document has changes, the current diagram is kept and the status
 * bar explains how to start the new one.
 */
function prepareEditor(query) {
  const wantsNew = query.new === "1";
  const type = DIAGRAM_TYPES.find((t) => t.id === query.type)?.id;
  const template = query.template ? templateById(query.template) : null;
  if (!wantsNew && !type && !template) return;

  const store = useDiagramStore.getState();
  const dirty = documentSnapshot(store.document) !== store.savedSnapshot;
  // A template is an explicit selection and must replace stale editor state;
  // ordinary "new" navigation still protects unsaved work.
  if (dirty && !template) {
    store.setStatus(
      `Kept your unsaved “${store.document.name}”. Use New for a fresh ${type || "diagram"}.`,
      "warn"
    );
    return;
  }
  store.newDocument(template?.type || type || store.diagram.diagram_type || "flowchart");
  if (template) {
    const diagram = templateDiagram(query.template);
    const loaded = store.loadDiagram(diagram, { confirmed: true });
    if (loaded?.ok) {
      const page = useDiagramStore.getState().document.pages[0];
      const renamedDocument = {
        ...useDiagramStore.getState().document,
        name: template.title,
        pages: useDiagramStore.getState().document.pages.map((item) =>
          item.id === page.id ? { ...item, name: template.pageName } : item
        ),
      };
      useDiagramStore.setState({ document: renamedDocument, diagram: loaded.diagram });
    }
  }
}

function projectIdFrom(path) {
  const match = /^\/projects\/([^/]+)\/?$/.exec(path);
  return match ? decodeURIComponent(match[1]) : null;
}

export default function Root() {
  const route = useRoute();
  const initAuth = useAuthStore((s) => s.initAuth);
  const user = useAuthStore((s) => s.user);
  const loading = useAuthStore((s) => s.loading);
  const configured = useAuthStore((s) => s.configured);

  // One subscription to Supabase's session for the whole app.
  useEffect(() => {
    initAuth();
  }, [initAuth]);

  // Keyed by the full route string so it runs once per arrival, not per render.
  useMemo(() => {
    if (route.path === "/editor") prepareEditor(route.query);
    return null;
  }, [route.key]);

  const projectId = projectIdFrom(route.path);
  const guard = { loading, user, configured, route };

  if (route.path === "/editor") return <App />;
  if (route.path === "/login") return <AuthPage mode="login" />;
  if (route.path === "/register" || route.path === "/signup") return <AuthPage mode="register" />;
  if (route.path === "/reset-password") return <AuthPage mode="reset" />;
  if (route.path === "/dashboard") {
    return (
      <RequireAuth {...guard}>
        <DashboardPage />
      </RequireAuth>
    );
  }
  if (projectId) {
    return (
      <RequireAuth {...guard}>
        <ProjectEditor projectId={projectId} />
      </RequireAuth>
    );
  }
  return <HomePage />;
}

/**
 * Sends signed-out visitors to the login page, remembering where they wanted
 * to go. When Supabase is not configured at all, it explains what to set
 * instead of redirecting to a login form that cannot work.
 */
function RequireAuth({ loading, user, configured, route, children }) {
  useEffect(() => {
    if (loading) return;
    if (configured && !user) {
      navigate(`/login?next=${encodeURIComponent(route.path)}`, { replace: true });
    }
  }, [loading, user, configured, route.path]);

  if (loading) {
    return (
      <div className="db-splash" aria-busy="true">
        <div className="db-spinner" />
        <h1>Checking your session…</h1>
      </div>
    );
  }

  if (!configured) {
    return (
      <div className="db-splash">
        <div className="db-splash-card">
          <h1>Connect Supabase to use projects</h1>
          <p>
            Accounts, the dashboard and cloud saving need a Supabase project. Add
            <code> VITE_SUPABASE_URL </code> and <code> VITE_SUPABASE_ANON_KEY </code> (or
            <code> VITE_SUPABASE_PUBLISHABLE_KEY </code>) to <code>.env</code>, restart the dev
            server, and run the SQL migration in <code>frontend/supabase/migrations</code>.
          </p>
          <p>The editor itself keeps working without an account — nothing is locked behind this.</p>
          <div className="db-splash-actions">
            <a className="lp-btn lp-btn-primary" href="#/editor">
              Open the editor
            </a>
            <a className="lp-btn lp-btn-ghost" href="#/">
              Back to home
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="db-splash" aria-busy="true">
        <div className="db-spinner" />
        <h1>Redirecting to sign in…</h1>
      </div>
    );
  }

  return children;
}
