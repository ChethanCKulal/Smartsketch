import { useState } from "react";
import { createPortal } from "react-dom";
import { FileJson, Image as ImageIcon, X } from "lucide-react";
import { exportPng, exportSvg } from "./exportDiagram";
import { useDiagramStore } from "../../state/diagramStore";
import { toFilePayload } from "../../schema/document";
import { downloadJson, safeFileName } from "../../utils/download";

const BACKGROUNDS = [
  { id: "white", label: "White", value: "#ffffff" },
  { id: "transparent", label: "Transparent", value: "transparent" },
  { id: "dark", label: "Dark", value: "#141414" },
  { id: "custom", label: "Custom", value: "#f4efe7" },
];

export default function ExportDialog({ open, onClose }) {
  const [format, setFormat] = useState("png");
  const [background, setBackground] = useState("#ffffff");
  const [pixelRatio, setPixelRatio] = useState("2");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!open) return null;

  const run = async () => {
    setBusy(true);
    setError("");
    try {
      const diagram = useDiagramStore.getState().diagram;
      const name = safeFileName(diagram.meta?.name || "smartsketch");
      if (format === "json") {
        downloadJson(`${name}.json`, toFilePayload(useDiagramStore.getState().document));
      } else if (format === "svg") {
        await exportSvg({ background, theme: background === "#141414" ? "dark" : "light" });
      } else {
        await exportPng({ background, pixelRatio: Number(pixelRatio) });
      }
      onClose();
    } catch (err) {
      setError(err?.message || "Export failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal export-dialog" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <div className="dialog-head">
          <div>
            <h2 id="export-title">Export diagram</h2>
            <p>Export the current page without editor chrome or selection handles.</p>
          </div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="Close export dialog"><X size={18} /></button>
        </div>

        <div className="export-options">
          <fieldset>
            <legend>Format</legend>
            <div className="export-format-grid">
              {[["png", "PNG", ImageIcon], ["svg", "SVG", FileJson], ["json", "JSON", FileJson]].map(([id, label, Icon]) => (
                <button type="button" key={id} className={format === id ? "selected" : ""} onClick={() => setFormat(id)}>
                  <Icon size={16} /> {label}
                </button>
              ))}
            </div>
          </fieldset>

          {format !== "json" ? (
            <fieldset>
              <legend>Background</legend>
              <div className="export-background-grid">
                {BACKGROUNDS.map((option) => (
                  <label key={option.id} className={background === option.value ? "selected" : ""}>
                    <input type="radio" name="export-background" checked={background === option.value} onChange={() => setBackground(option.value)} />
                    {option.label}
                    {option.id === "custom" ? <input type="color" value={background === "transparent" ? option.value : background} onChange={(event) => setBackground(event.target.value)} aria-label="Custom export colour" /> : null}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}

          {format === "png" ? (
            <label className="export-field">PNG resolution
              <select value={pixelRatio} onChange={(event) => setPixelRatio(event.target.value)}>
                <option value="1">Standard (1×)</option>
                <option value="2">High (2×)</option>
                <option value="3">Very high (3×)</option>
              </select>
            </label>
          ) : null}
        </div>
        {error ? <p className="dialog-error" role="alert">{error}</p> : null}
        <div className="modal-actions">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" disabled={busy} onClick={run}>{busy ? "Exporting…" : `Export ${format.toUpperCase()}`}</button>
        </div>
      </div>
    </div>
    ),
    document.body,
  );
}
