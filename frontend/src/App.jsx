import { useEffect, useMemo, useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import Toolbar from "./components/Toolbar/Toolbar";
import ShapePanel from "./components/ShapePanel/ShapePanel";
import Canvas from "./components/Canvas/Canvas";
import PropertiesPanel from "./components/PropertiesPanel/PropertiesPanel";
import Chatbot from "./components/Chatbot/Chatbot";
import UploadModal from "./components/Upload/UploadModal";
import PageBar from "./components/PageBar/PageBar";
import NewDocumentDialog from "./components/Dialogs/NewDocumentDialog";
import CodeImportDialog from "./components/Import/CodeImportDialog";
import TextToDiagramDialog from "./components/Dialogs/TextToDiagramDialog";
import ValidationPanel from "./components/Dialogs/ValidationPanel";
import ConfirmDialog from "./components/Dialogs/ConfirmDialog";
import { useDiagramStore } from "./state/diagramStore";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { useClipboardPaste } from "./hooks/useClipboardPaste";
import { documentSnapshot } from "./schema/document";
import { healthCheck } from "./services/api";
import VersionHistory from "./components/VersionHistory/VersionHistory";
import { useProjectAutosave } from "./hooks/useProjectAutosave";
import { useProjectStore } from "./state/projectStore";
import { useReplaceStore } from "./state/replaceStore";
import { writeLastPage } from "./services/projects";

export default function App() {
  const [rightTab, setRightTab] = useState("properties");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [textOpen, setTextOpen] = useState(false);
  const [validateOpen, setValidateOpen] = useState(false);
  const diagram = useDiagramStore((s) => s.diagram);
  const doc = useDiagramStore((s) => s.document);
  const savedSnapshot = useDiagramStore((s) => s.savedSnapshot);
  const activePageId = useDiagramStore((s) => s.activePageId);
  const status = useDiagramStore((s) => s.status);
  const statusKind = useDiagramStore((s) => s.statusKind);
  const zoom = useDiagramStore((s) => s.zoom);
  const selectedIds = useDiagramStore((s) => s.selectedIds);
  const loadDiagram = useDiagramStore((s) => s.loadDiagram);
  const loadDocument = useDiagramStore((s) => s.loadDocument);
  const newDocument = useDiagramStore((s) => s.newDocument);
  const importPages = useDiagramStore((s) => s.importPages);
  const setStatus = useDiagramStore((s) => s.setStatus);
  const project = useProjectStore((s) => s.project);
  const saveState = useProjectStore((s) => s.saveState);
  const saveError = useProjectStore((s) => s.saveError);

  useKeyboardShortcuts();
  // Pasting diagram XML renders it straight onto the canvas (see the hook).
  useClipboardPaste();
  // Cloud projects save themselves a moment after editing stops.
  useProjectAutosave(Boolean(project));

  // Remember which page was open, per project, in this browser.
  useEffect(() => {
    if (project && activePageId) writeLastPage(project.id, activePageId);
  }, [project, activePageId]);

  // Dirtiness is a snapshot comparison, not a flag: undo back to the saved state
  // makes the document clean again, and selection/zoom never touch it.
  const dirty = useMemo(() => documentSnapshot(doc) !== savedSnapshot, [doc, savedSnapshot]);
  const pageIndex = Math.max(0, doc.pages.findIndex((page) => page.id === activePageId));

  useEffect(() => {
    healthCheck().then((h) => {
      if (!h.ok) setStatus("Backend offline — editor still works locally.", "warn");
      else setStatus("Ready", "ok");
    });
  }, [setStatus]);

  // One native warning for unsaved document data. Nothing else registers a
  // beforeunload listener, so there is exactly one prompt.
  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = "";
      return "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const handleNew = () => {
    if (dirty) {
      setNewOpen(true);
      return;
    }
    newDocument(diagram.diagram_type);
  };

  const handleGenerated = (result) => {
    if (!result?.diagram) return;
    // An occupied page asks first; the text dialog stays open until the diagram
    // really lands, so Cancel returns to the generated preview unchanged.
    const loaded = loadDiagram(result.diagram, {
      after: (applied) => {
        if (!applied?.ok) return;
        setTextOpen(false);
        const warnings = result.warnings?.length || 0;
        setStatus(
          `${result.message}${warnings ? ` ${warnings} warning${warnings === 1 ? "" : "s"} reported.` : ""}`,
          warnings ? "warn" : "ok"
        );
        window.setTimeout(() => window.__scFit?.({ padding: 0.2 }), 120);
      },
    });
    if (loaded?.pending) return;
    if (!loaded?.ok) {
      setStatus(loaded?.error || "The generated diagram could not be loaded.", "error");
    }
  };

  const handleCodeImport = (parsed, { asNewPage } = {}) => {
    const pages = parsed?.pages || [];
    if (!pages.length) return;

    const warnings = parsed.warnings?.length || 0;
    const counts = `${parsed.stats.shapes} shape${parsed.stats.shapes === 1 ? "" : "s"}, ${
      parsed.stats.connectors
    } connector${parsed.stats.connectors === 1 ? "" : "s"}`;
    const source =
      parsed.format === "plantuml"
        ? "PlantUML"
        : parsed.format === "erxml"
          ? "the ER schema"
          : "diagram XML";
    const suffix = warnings ? ` — ${warnings} warning${warnings === 1 ? "" : "s"}` : "";

    if (pages.length > 1 || asNewPage) {
      importPages(pages.map((page) => ({ name: page.name, diagram: page.diagram })));
      setStatus(
        `Imported ${pages.length} page${pages.length === 1 ? "" : "s"} from ${source}: ${counts}${suffix}.`,
        warnings ? "warn" : "ok"
      );
    } else {
      const loaded = loadDiagram(pages[0].diagram, {
        after: (applied) => {
          if (applied?.ok) {
            setStatus(`Imported ${counts} from ${source}${suffix}.`, warnings ? "warn" : "ok");
          }
        },
      });
      if (loaded?.pending) return;
      if (!loaded?.ok) {
        setStatus(loaded?.error || "The imported diagram could not be loaded.", "error");
        return;
      }
    }

    // The new content lands after React commits; fit once it is on the canvas.
    window.setTimeout(() => window.__scFit?.({ padding: 0.2 }), 120);
  };

  return (
    <div className="app-shell">
      <Toolbar
        onUpload={() => setUploadOpen(true)}
        onOpenFile={(data) => loadDocument(data)}
        onNew={handleNew}
        onCode={() => setCodeOpen(true)}
        onVersions={() => setVersionsOpen(true)}
        onTextToDiagram={() => setTextOpen(true)}
        onValidate={() => setValidateOpen(true)}
      />
      <div className="workspace">
        <ShapePanel />
        <ReactFlowProvider>
          <div className="canvas-column">
            <Canvas />
            <PageBar onNotice={(message, kind) => setStatus(message, kind)} />
          </div>
        </ReactFlowProvider>
        <aside className="right-panel">
          <div className="right-tabs">
            <button className={rightTab === "properties" ? "active" : ""} onClick={() => setRightTab("properties")}>
              Properties
            </button>
            <button className={rightTab === "chat" ? "active" : ""} onClick={() => setRightTab("chat")}>
              Chatbot
            </button>
          </div>
          {rightTab === "properties" ? <PropertiesPanel /> : <Chatbot />}
        </aside>
      </div>
      <footer className={`status-bar ${statusKind}`}>
        <span>
          {status}
          {dirty ? <span className="dirty-dot" title="Unsaved changes"> ●</span> : null}
          {project ? (
            <span className={`save-state ${saveState}`} title={saveError || ""}>
              {saveState === "saving"
                ? "Saving…"
                : saveState === "saved"
                  ? "Saved"
                  : saveState === "error"
                    ? "Save failed"
                    : saveState === "conflict"
                      ? "Save conflict"
                      : "Autosave on"}
            </span>
          ) : null}
        </span>
        <span>
          {doc.name} · page {pageIndex + 1}/{doc.pages.length} · {diagram.diagram_type} · {diagram.nodes.length} node
          {diagram.nodes.length === 1 ? "" : "s"} · {diagram.edges.length} edge
          {diagram.edges.length === 1 ? "" : "s"} · {selectedIds.length} selected · {Math.round(zoom * 100)}%
        </span>
      </footer>
      <UploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onSourceImage={(file) => {
          // The prepared upload is stored beside the project on the next save.
          if (useProjectStore.getState().project) {
            useProjectStore.getState().setPendingOriginal(file);
          }
        }}
        onRecognized={(result) => {
          if (!result.diagram) return;
          // Recognition replaces the page too, so it asks the same question.
          const loaded = loadDiagram(result.diagram, {
            after: (applied) => {
              if (!applied?.ok) return;
              setStatus(result.message || "Recognition complete.", result.partial ? "warn" : "ok");
              setUploadOpen(false);
            },
          });
          if (loaded?.pending) return;
          if (!loaded?.ok) {
            setStatus(loaded?.error || "The recognized diagram could not be loaded.", "error");
          }
        }}
      />
      <NewDocumentDialog open={newOpen} onCancel={() => setNewOpen(false)} />
      <CodeImportDialog open={codeOpen} onClose={() => setCodeOpen(false)} onImport={handleCodeImport} />
      <VersionHistory open={versionsOpen} onClose={() => setVersionsOpen(false)} />
      <TextToDiagramDialog
        open={textOpen}
        onClose={() => setTextOpen(false)}
        onGenerated={handleGenerated}
      />
      <ValidationPanel open={validateOpen} onClose={() => setValidateOpen(false)} />
      <ReplaceDiagramDialog />
    </div>
  );
}

/** The confirmation every whole-diagram replacement goes through. */
function ReplaceDiagramDialog() {
  const pending = useReplaceStore((s) => s.pending);
  const confirm = useReplaceStore((s) => s.confirm);
  const cancel = useReplaceStore((s) => s.cancel);

  return (
    <ConfirmDialog
      open={Boolean(pending)}
      title={pending?.title || "Replace existing diagram?"}
      confirmLabel={pending?.confirmLabel || "Replace diagram"}
      onConfirm={confirm}
      onCancel={cancel}
    >
      {pending?.message ||
        "The current canvas contains an existing diagram. Generating a new diagram will replace the current content. Do you want to continue?"}
    </ConfirmDialog>
  );
}
