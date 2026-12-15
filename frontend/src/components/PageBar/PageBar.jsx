import { useEffect, useRef, useState } from "react";
import { ChevronDown, MoreHorizontal, Pencil, Plus } from "lucide-react";
import { pageHasContent } from "../../schema/document";
import { useDiagramStore } from "../../state/diagramStore";
import { useProjectStore } from "../../state/projectStore";
import ConfirmDialog from "../Dialogs/ConfirmDialog";

/**
 * The page strip under the canvas: clean page-name tabs that scroll sideways, a
 * page switcher for long documents, and the actions for the active page.
 * Double-click a tab to rename it.
 */
export default function PageBar({ onNotice }) {
  const document = useDiagramStore((s) => s.document);
  const activePageId = useDiagramStore((s) => s.activePageId);
  const setActivePage = useDiagramStore((s) => s.setActivePage);
  const addPage = useDiagramStore((s) => s.addPage);
  const duplicatePage = useDiagramStore((s) => s.duplicatePage);
  const renamePage = useDiagramStore((s) => s.renamePage);
  const deletePage = useDiagramStore((s) => s.deletePage);
  const movePage = useDiagramStore((s) => s.movePage);

  const [renaming, setRenaming] = useState(null); // { id, value }
  const [renameError, setRenameError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);
  const renameRef = useRef(null);
  const barRef = useRef(null);
  const tabsRef = useRef(null);

  const pages = document.pages;
  const activeIndex = pages.findIndex((page) => page.id === activePageId);
  const active = pages[activeIndex] || pages[0];
  const single = pages.length <= 1;

  useEffect(() => {
    if (renaming?.id && renameRef.current) {
      renameRef.current.focus();
      renameRef.current.select();
    }
  // Do not depend on `renaming.value`: doing so would select the entire input
  // again after every keystroke and makes the next character replace the first.
  }, [renaming?.id]);

  // Keep the active tab in view when the page changes from elsewhere.
  useEffect(() => {
    const tab = tabsRef.current?.querySelector('[aria-selected="true"]');
    tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activePageId]);

  // Close the popovers on an outside click.
  useEffect(() => {
    if (!menuOpen && !switcherOpen) return undefined;
    const onDown = (event) => {
      if (barRef.current && !barRef.current.contains(event.target)) {
        setMenuOpen(false);
        setSwitcherOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [menuOpen, switcherOpen]);

  /** Why a name cannot be used, or "" when it is fine. */
  const renameProblem = (id, value) => {
    const trimmed = String(value || "").trim();
    if (!trimmed) return "A page name cannot be empty.";
    if (trimmed.length > 60) return "Use 60 characters or fewer.";
    if (pages.some((page) => page.id !== id && page.name === trimmed)) {
      return `A page named "${trimmed}" already exists.`;
    }
    return "";
  };

  const startRename = (page) => {
    setMenuOpen(false);
    setRenameError("");
    setRenaming({ id: page.id, value: page.name });
  };

  const cancelRename = () => {
    setRenaming(null);
    setRenameError("");
  };

  /** Returns true when the page was actually renamed. */
  const commitRename = () => {
    if (!renaming) return false;
    const page = pages.find((item) => item.id === renaming.id);
    const trimmed = renaming.value.trim();
    if (page && trimmed === page.name) {
      cancelRename();
      return false;
    }
    const problem = renameProblem(renaming.id, trimmed);
    if (problem) {
      setRenameError(problem);
      return false;
    }
    if (!renamePage(renaming.id, trimmed)) {
      setRenameError("That page name could not be used.");
      return false;
    }
    cancelRename();
    // A cloud project writes the new name on the next save; asking for it now
    // means a rename survives even if the tab is closed straight away.
    if (useProjectStore.getState().project) {
      useProjectStore.getState().saveNow({ thumbnail: false });
    }
    return true;
  };

  // Clicking away discards an invalid draft and says why, rather than leaving a
  // name that silently did not change.
  const blurRename = () => {
    if (!renaming) return;
    const problem = renameProblem(renaming.id, renaming.value);
    if (problem) {
      onNotice?.(problem, "error");
      cancelRename();
      return;
    }
    commitRename();
  };

  const requestDelete = (page) => {
    setMenuOpen(false);
    if (pages.length <= 1) {
      onNotice?.("A document needs at least one page.", "error");
      return;
    }
    if (pageHasContent(page)) {
      setPendingDelete(page);
      return;
    }
    deletePage(page.id);
  };

  const confirmDelete = () => {
    if (pendingDelete) deletePage(pendingDelete.id);
    setPendingDelete(null);
  };

  return (
    <nav className="page-bar" aria-label="Diagram pages" ref={barRef}>
      <div className="page-tabs" role="tablist" aria-label="Pages" ref={tabsRef}>
        {pages.map((page, index) => {
          const isActive = page.id === active?.id;
          if (renaming?.id === page.id) {
            return (
              <div className="page-tab renaming" key={page.id}>
                <input
                  ref={renameRef}
                  value={renaming.value}
                  aria-label="Page name"
                  aria-invalid={Boolean(renameError)}
                  onChange={(event) => {
                    const value = event.target.value;
                    setRenaming({ id: page.id, value });
                    setRenameError(renameProblem(page.id, value));
                  }}
                  onBlur={blurRename}
                  onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === "Enter") commitRename();
                    if (event.key === "Escape") cancelRename();
                  }}
                />
                {renameError ? (
                  <span className="page-rename-error" role="alert">
                    {renameError}
                  </span>
                ) : null}
              </div>
            );
          }
          return (
            <button
              key={page.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`page-tab ${isActive ? "active" : ""}`}
              title={`${page.name} — ${page.diagram.diagram_type}, ${page.diagram.nodes.length} node(s), ${page.diagram.edges.length} connector(s). Double-click to rename.`}
              onClick={() => setActivePage(page.id)}
              onDoubleClick={() => startRename(page)}
              onAuxClick={(event) => {
                if (event.button === 1) event.preventDefault();
              }}
              data-index={index}
            >
              <span className="page-tab-name">{page.name}</span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        className="page-btn page-rename"
        title={active ? `Rename ${active.name}` : "Rename page"}
        aria-label="Rename page"
        disabled={!active}
        onClick={() => startRename(active)}
      >
        <Pencil size={13} aria-hidden="true" />
      </button>

      <button
        type="button"
        className="page-btn page-add"
        title="Add a page"
        aria-label="Add a page"
        onClick={() => addPage()}
      >
        <Plus size={14} aria-hidden="true" />
      </button>

      {!single ? (
        <div className="export-menu page-switcher">
          <button
            type="button"
            className={`page-switcher-btn ${switcherOpen ? "active" : ""}`}
            title={`Go to page — ${active?.name || ""}`}
            aria-haspopup="menu"
            aria-expanded={switcherOpen}
            onClick={() => {
              setSwitcherOpen((open) => !open);
              setMenuOpen(false);
            }}
          >
            Page {activeIndex + 1} / {pages.length}
            <ChevronDown size={13} aria-hidden="true" />
          </button>
          {switcherOpen ? (
            <div className="export-pop page-pop page-list-pop" role="menu">
              {pages.map((page, index) => (
                <button
                  key={page.id}
                  type="button"
                  role="menuitem"
                  className={page.id === active?.id ? "active" : ""}
                  onClick={() => {
                    setActivePage(page.id);
                    setSwitcherOpen(false);
                  }}
                >
                  <span className="page-list-index">{index + 1}</span>
                  {page.name}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="page-menu export-menu">
        <button
          type="button"
          className={`page-btn ${menuOpen ? "active" : ""}`}
          title={`Actions for ${active?.name || "this page"}`}
          aria-label="Page actions"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => {
            setMenuOpen((open) => !open);
            setSwitcherOpen(false);
          }}
        >
          <MoreHorizontal size={16} aria-hidden="true" />
        </button>
        {menuOpen && active ? (
          <div className="export-pop page-pop" role="menu">
            <div className="pop-title">{active.name}</div>
            <button type="button" role="menuitem" onClick={() => startRename(active)}>
              Rename…
            </button>
            <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); duplicatePage(active.id); }}>
              Duplicate
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={activeIndex <= 0}
              onClick={() => { setMenuOpen(false); movePage(active.id, -1); }}
            >
              Move left
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={activeIndex >= pages.length - 1}
              onClick={() => { setMenuOpen(false); movePage(active.id, 1); }}
            >
              Move right
            </button>
            <button
              type="button"
              role="menuitem"
              className="danger"
              disabled={single}
              title={single ? "A document needs at least one page" : "Delete this page"}
              onClick={() => requestDelete(active)}
            >
              Delete page
            </button>
          </div>
        ) : null}
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={`Delete ${pendingDelete?.name || "page"}?`}
        danger
        confirmLabel="Delete page"
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      >
        This page contains {pendingDelete?.diagram.nodes.length || 0} shape
        {(pendingDelete?.diagram.nodes.length || 0) === 1 ? "" : "s"} and{" "}
        {pendingDelete?.diagram.edges.length || 0} connector
        {(pendingDelete?.diagram.edges.length || 0) === 1 ? "" : "s"}. Deleting it cannot be
        undone. The other pages are not affected.
      </ConfirmDialog>
    </nav>
  );
}
