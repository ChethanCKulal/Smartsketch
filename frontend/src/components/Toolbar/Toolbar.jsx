import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Code2,
  Download,
  FileJson,
  FilePlus2,
  FolderOpen,
  History,
  Image as ImageIcon,
  ImageOff,
  Moon,
  Palette,
  Save,
  ShieldCheck,
  Sparkles,
  Sun,
  ImageUp,
} from "lucide-react";
import { DIAGRAM_TYPES } from "../../schema/canonical";
import { ACTIONS } from "../../canvas/commands/types";
import { useDiagramStore } from "../../state/diagramStore";
import { CANVAS_BACKGROUNDS, useUiStore } from "../../state/uiStore";
import { exportPng, exportSvg, openJsonFile } from "../Export/exportDiagram";
import ExportDialog from "../Export/ExportDialog";
import { useProjectStore } from "../../state/projectStore";

/**
 * The editor header. Everything that used to be a row of text buttons is now a
 * File menu, so the bar holds only the document identity, its version pill, the
 * diagram type and the primary Export action.
 */
export default function Toolbar({
  onUpload,
  onOpenFile,
  onNew,
  onCode,
  onVersions,
  onTextToDiagram,
  onValidate,
}) {
  const doc = useDiagramStore((s) => s.document);
  const diagram = useDiagramStore((s) => s.diagram);
  const dispatch = useDiagramStore((s) => s.dispatch);
  const renameDocument = useDiagramStore((s) => s.renameDocument);
  const saveDocument = useDiagramStore((s) => s.saveDocument);
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const canvasBackground = useUiStore((s) => s.canvasBackground);
  const setCanvasBackground = useUiStore((s) => s.setCanvasBackground);
  const gridVisible = useUiStore((s) => s.gridVisible);
  const setGridVisible = useUiStore((s) => s.setGridVisible);
  const project = useProjectStore((s) => s.project);
  const saveNow = useProjectStore((s) => s.saveNow);

  const [fileOpen, setFileOpen] = useState(false);
  const [exportOpen] = useState(false);
  const [canvasOpen, setCanvasOpen] = useState(false);
  const [customExportOpen, setCustomExportOpen] = useState(false);
  const [title, setTitle] = useState(doc.name);
  const fileRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => setTitle(doc.name), [doc.name]);

  // One outside click closes whichever popover is open.
  useEffect(() => {
    if (!fileOpen && !canvasOpen) return undefined;
    const onDown = (event) => {
      if (menuRef.current?.contains(event.target)) return;
      setFileOpen(false);
      setCanvasOpen(false);
    };
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      setFileOpen(false);
      setCanvasOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [fileOpen, canvasOpen]);

  const closeMenus = () => {
    setFileOpen(false);
    setCanvasOpen(false);
  };

  const describe = (fn) => () => {
    closeMenus();
    fn();
  };

  const commitTitle = () => {
    const next = title.trim();
    if (!next || next === doc.name) {
      setTitle(doc.name);
      return;
    }
    renameDocument(next);
  };

  const save = () => (project ? saveNow({ manual: true }) : saveDocument());
  const nextTheme = theme === "dark" ? "light" : "dark";
  const customColor = /^#[0-9a-f]{6}$/i.test(canvasBackground) ? canvasBackground : "#141414";

  return (
    <header className="top-toolbar">
      <a className="tb-brand" href="#/" title="SmartSketch home">
        <span className="brand-mark" aria-hidden="true" />
        <span className="tb-brand-text">SmartSketch</span>
      </a>

      <div className="tb-menus" ref={menuRef}>
        <div className="export-menu">
          <button
            type="button"
            className={`tb-btn tb-file-btn ${fileOpen ? "active" : ""}`}
            aria-haspopup="menu"
            aria-expanded={fileOpen}
            title="Document actions"
            onClick={() => {
              setFileOpen((open) => !open);
              setCanvasOpen(false);
            }}
          >
            File
            <ChevronDown size={14} aria-hidden="true" />
          </button>
          {fileOpen && (
            <div className="tb-menu export-pop" role="menu">
              <button type="button" role="menuitem" onClick={describe(onNew)}>
                <FilePlus2 size={16} aria-hidden="true" />
                New document
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={describe(() => fileRef.current?.click())}
              >
                <FolderOpen size={16} aria-hidden="true" />
                Open JSON…
              </button>
              <button type="button" role="menuitem" onClick={describe(save)}>
                <Save size={16} aria-hidden="true" />
                Save
                <span className="pop-key">Ctrl+S</span>
              </button>
              <div className="pop-divider" role="separator" />
              <button type="button" role="menuitem" onClick={describe(onUpload)}>
                <ImageUp size={16} aria-hidden="true" />
                Upload sketch…
              </button>
              <button type="button" role="menuitem" onClick={describe(onCode)}>
                <Code2 size={16} aria-hidden="true" />
                PlantUML / XML…
              </button>
              <div className="pop-divider" role="separator" />
              <button type="button" role="menuitem" onClick={describe(onValidate)}>
                <ShieldCheck size={16} aria-hidden="true" />
                Validate diagram
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          className="tb-btn tb-text-action"
          title="Generate a diagram from a written description"
          onClick={onTextToDiagram}
        >
          <Sparkles size={15} aria-hidden="true" />
          Text to diagram
        </button>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="application/json"
        hidden
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          const data = await openJsonFile(file);
          onOpenFile(data);
        }}
      />

      <input
        className="tb-title"
        value={title}
        aria-label="Document name"
        spellCheck={false}
        title="Document name — click to rename"
        onChange={(event) => setTitle(event.target.value)}
        onBlur={commitTitle}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") {
            setTitle(doc.name);
            event.currentTarget.blur();
          }
        }}
      />

      {project ? (
        <button type="button" className="tb-pill" onClick={onVersions} title="Version history for this page">
          <History size={15} aria-hidden="true" />
          Versions
        </button>
      ) : null}

      <select
        className="toolbar-select"
        title="Diagram type"
        aria-label="Diagram type"
        value={diagram.diagram_type}
        onChange={(event) =>
          dispatch({
            action: ACTIONS.SET_DIAGRAM_TYPE,
            payload: { diagram_type: event.target.value },
          })
        }
      >
        {DIAGRAM_TYPES.map((type) => (
          <option key={type.id} value={type.id}>
            {type.label}
          </option>
        ))}
      </select>

      <div className="toolbar-end">
        <div className="export-menu">
          <button
            type="button"
            className={`tb-icon-btn ${canvasOpen ? "active" : ""}`}
            title="Canvas background and grid"
            aria-label="Canvas background and grid"
            onClick={() => {
              setCanvasOpen((open) => !open);
              setFileOpen(false);
            }}
          >
            <Palette size={17} aria-hidden="true" />
          </button>
          {canvasOpen && (
            <div className="export-pop canvas-pop">
              <div className="pop-title">Canvas background</div>
              {CANVAS_BACKGROUNDS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={canvasBackground === option.id ? "active" : ""}
                  onClick={() => setCanvasBackground(option.id)}
                >
                  <span className={`bg-dot ${option.id}`} aria-hidden="true" />
                  {option.label}
                </button>
              ))}
              <label className="pop-field">
                Custom
                <input
                  type="color"
                  value={customColor}
                  aria-label="Custom canvas background"
                  onChange={(event) => setCanvasBackground(event.target.value)}
                />
              </label>
              <label className="pop-check">
                <input
                  type="checkbox"
                  checked={gridVisible}
                  onChange={(event) => setGridVisible(event.target.checked)}
                />
                Show grid
              </label>
            </div>
          )}
        </div>

        <button
          type="button"
          className="tb-icon-btn"
          title={`Switch to ${nextTheme} theme`}
          aria-label={`Switch to ${nextTheme} theme`}
          onClick={toggleTheme}
        >
          {nextTheme === "light" ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
        </button>

        <div className="export-menu">
          <button
            type="button"
            className="tb-primary"
            aria-haspopup="menu"
            aria-expanded={exportOpen}
            onClick={() => {
              closeMenus();
              setCustomExportOpen(true);
            }}
          >
            <Download size={16} aria-hidden="true" />
            Export
            <ChevronDown size={14} aria-hidden="true" />
          </button>
          {exportOpen && (
            <div className="tb-menu export-pop" role="menu">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  closeMenus();
                  setCustomExportOpen(true);
                }}
              >
                <Download size={16} aria-hidden="true" />
                Custom export…
              </button>
              <div className="pop-divider" role="separator" />
              <div className="pop-title">Dark canvas</div>
              <button
                type="button"
                role="menuitem"
                onClick={describe(() => exportPng({ background: "#141414" }))}
              >
                <Moon size={16} aria-hidden="true" />
                PNG · dark canvas
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={describe(() => exportSvg({ background: "#141414", theme: "dark" }))}
              >
                <FileJson size={16} aria-hidden="true" />
                SVG · dark canvas
              </button>
              <div className="pop-divider" role="separator" />
              <div className="pop-title">Light / transparent</div>
              <button
                type="button"
                role="menuitem"
                onClick={describe(() => exportPng({ background: "#ffffff" }))}
              >
                <ImageIcon size={16} aria-hidden="true" />
                PNG · white
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={describe(() => exportPng({ background: "transparent" }))}
              >
                <ImageOff size={16} aria-hidden="true" />
                PNG · transparent
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={describe(() => exportSvg({ background: "#ffffff", theme: "light" }))}
              >
                <FileJson size={16} aria-hidden="true" />
                SVG · light
              </button>
              <div className="pop-divider" role="separator" />
              <button type="button" role="menuitem" onClick={describe(saveDocument)}>
                <FileJson size={16} aria-hidden="true" />
                JSON · all pages
              </button>
            </div>
          )}
        </div>
      </div>
      <ExportDialog open={customExportOpen} onClose={() => setCustomExportOpen(false)} />
    </header>
  );
}
