import {
  ClipboardPaste,
  Copy,
  Group,
  Lock,
  Magnet,
  Redo2,
  Scissors,
  Trash2,
  Undo2,
  Ungroup,
  Unlock,
} from "lucide-react";
import { ACTIONS } from "../../canvas/commands/types";
import { useDiagramStore } from "../../state/diagramStore";

/**
 * The floating editing pill over the canvas. Undo/redo, clipboard, delete,
 * grouping, locking and snapping live here instead of the header, with the
 * keyboard shortcut in each tooltip.
 */
export default function CanvasActions() {
  const diagram = useDiagramStore((s) => s.diagram);
  const dispatch = useDiagramStore((s) => s.dispatch);
  const undo = useDiagramStore((s) => s.undo);
  const redo = useDiagramStore((s) => s.redo);
  const history = useDiagramStore((s) => s.history);
  const selectedIds = useDiagramStore((s) => s.selectedIds);
  const selectedEdgeIds = useDiagramStore((s) => s.selectedEdgeIds);
  const clipboard = useDiagramStore((s) => s.clipboard);
  const setClipboard = useDiagramStore((s) => s.setClipboard);
  const snapToGrid = useDiagramStore((s) => s.snapToGrid);
  const setSnap = useDiagramStore((s) => s.setSnap);

  const selectedNodes = diagram.nodes.filter((node) => selectedIds.includes(node.id));
  const allLocked = selectedNodes.length > 0 && selectedNodes.every((node) => node.locked);

  const copy = () => {
    const nodes = selectedNodes.map((node) => structuredClone(node));
    const ids = new Set(nodes.map((node) => node.id));
    const edges = diagram.edges
      .filter((edge) => ids.has(edge.source) && ids.has(edge.target))
      .map((edge) => structuredClone(edge));
    setClipboard({ nodes, edges });
  };

  const cut = () => {
    copy();
    dispatch({
      action: ACTIONS.DELETE_SELECTION,
      payload: { ids: [...selectedIds, ...selectedEdgeIds] },
    });
  };

  const paste = () => {
    if (!clipboard.nodes?.length) return;
    dispatch({ action: ACTIONS.PASTE, payload: clipboard });
  };

  return (
    <div className="canvas-pill" role="toolbar" aria-label="Editing actions">
      <PillButton title="Undo (Ctrl+Z)" onClick={undo} disabled={!history.past.length}>
        <Undo2 size={18} aria-hidden="true" />
      </PillButton>
      <PillButton title="Redo (Ctrl+Y)" onClick={redo} disabled={!history.future.length}>
        <Redo2 size={18} aria-hidden="true" />
      </PillButton>

      <span className="pill-sep" aria-hidden="true" />

      <PillButton title="Copy (Ctrl+C)" onClick={copy} disabled={!selectedIds.length}>
        <Copy size={18} aria-hidden="true" />
      </PillButton>
      <PillButton
        title="Paste (Ctrl+V)"
        onClick={paste}
        disabled={!clipboard.nodes?.length}
      >
        <ClipboardPaste size={18} aria-hidden="true" />
      </PillButton>
      <PillButton title="Cut (Ctrl+X)" onClick={cut} disabled={!selectedIds.length}>
        <Scissors size={18} aria-hidden="true" />
      </PillButton>
      <PillButton
        title="Delete (Del)"
        onClick={() =>
          dispatch({
            action: ACTIONS.DELETE_SELECTION,
            payload: { ids: [...selectedIds, ...selectedEdgeIds] },
          })
        }
        disabled={!selectedIds.length && !selectedEdgeIds.length}
      >
        <Trash2 size={18} aria-hidden="true" />
      </PillButton>

      <span className="pill-sep" aria-hidden="true" />

      <PillButton
        title="Group selection (Ctrl+G)"
        onClick={() => dispatch({ action: ACTIONS.GROUP, payload: { ids: selectedIds } })}
        disabled={selectedIds.length < 2}
      >
        <Group size={18} aria-hidden="true" />
      </PillButton>
      <PillButton
        title="Ungroup selection (Ctrl+Shift+G)"
        onClick={() => dispatch({ action: ACTIONS.UNGROUP, payload: { ids: selectedIds } })}
        disabled={!selectedNodes.some((node) => node.type === "group")}
      >
        <Ungroup size={18} aria-hidden="true" />
      </PillButton>
      <PillButton
        title={allLocked ? "Unlock selection" : "Lock selection"}
        onClick={() =>
          dispatch({
            action: allLocked ? ACTIONS.UNLOCK : ACTIONS.LOCK,
            payload: { ids: selectedIds },
          })
        }
        disabled={!selectedIds.length}
      >
        {allLocked ? <Unlock size={18} aria-hidden="true" /> : <Lock size={18} aria-hidden="true" />}
      </PillButton>
      <PillButton
        title={`${snapToGrid ? "Disable" : "Enable"} snap to grid`}
        onClick={() => setSnap(!snapToGrid)}
        active={snapToGrid}
      >
        <Magnet size={18} aria-hidden="true" />
      </PillButton>
    </div>
  );
}

function PillButton({ title, onClick, disabled, active, children }) {
  return (
    <button
      type="button"
      className={`pill-btn ${active ? "active" : ""}`}
      title={title}
      aria-label={title}
      aria-pressed={active ? "true" : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
