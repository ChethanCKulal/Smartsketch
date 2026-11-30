import { useEffect, useMemo, useState } from "react";
import { DIAGRAM_TYPES } from "../../schema/canonical";
import { detectCodeFormat, parseCodeText } from "../../import/codeImport";
import { parseErSchemaXml } from "../../import/erXml";
import { parsePlantUml } from "../../import/plantuml";
import { useDiagramStore } from "../../state/diagramStore";

const FAMILY_LABELS = {
  flowchart: "Flowchart",
  uml: "UML class",
  er: "ER",
  dfd: "DFD",
};

const PLACEHOLDER = `@startuml
class Student {
  +name: String
  +enrol(c: Course)
}
class Course
Student "1" -- "*" Course : enrols
@enduml

…or paste draw.io XML (<mxfile> / <mxGraphModel>),
or an ER schema:
<erDiagram name="Shop">
  <entities>
    <entity name="Customer">
      <attributes>
        <attribute name="id" type="INT" key="PK" />
      </attributes>
    </entity>
  </entities>
</erDiagram>`;

/**
 * Add a diagram from code: PlantUML, or the XML draw.io exports.
 *
 * PlantUML states its own notation, so it is read live and reports the family it
 * resolves to (plus anything skipped) before importing. XML carries no notation,
 * so the family is chosen here, defaulting to the page's own.
 */
export default function CodeImportDialog({ open, onClose, onImport }) {
  const activeFamily = useDiagramStore((s) => s.diagram?.diagram_type) || "flowchart";
  const [text, setText] = useState("");
  const [family, setFamily] = useState("auto");
  const [asNewPage, setAsNewPage] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const format = useMemo(() => detectCodeFormat(text), [text]);

  // PlantUML is pure text, so it can be read as you type and the dialog can say
  // exactly what will appear before anything touches the canvas.
  const preview = useMemo(() => {
    if (format === "erxml") {
      try {
        const parsed = parseErSchemaXml(text);
        return {
          ok: true,
          kind: "erxml",
          family: "er",
          stats: parsed.stats,
          warnings: parsed.warnings,
          name: parsed.diagram.meta.name,
          entities: parsed.schema.entities.length,
        };
      } catch (err) {
        return {
          ok: false,
          message: err?.message || "That ER schema could not be read.",
          details: err?.details || [],
        };
      }
    }
    if (format !== "plantuml") return null;
    try {
      const parsed = parsePlantUml(text);
      return {
        ok: true,
        family: parsed.family,
        stats: parsed.stats,
        warnings: parsed.warnings,
        name: parsed.diagram.meta.name,
      };
    } catch (err) {
      return {
        ok: false,
        message: err?.message || "That PlantUML could not be read.",
        details: err?.details || [],
      };
    }
  }, [format, text]);

  // The error only describes the text that was submitted: editing it (or
  // reopening) must not leave a failure sitting under a now-valid document.
  useEffect(() => {
    setError(null);
  }, [open, text, family]);

  if (!open) return null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const parsed = await parseCodeText(text, { family, currentFamily: activeFamily });
      onImport(parsed, { asNewPage });
      onClose();
    } catch (err) {
      setError({
        message: err?.message || "That code could not be imported.",
        details: err?.details || [],
      });
    } finally {
      setBusy(false);
    }
  };

  const importable =
    format === "plantuml" || format === "erxml" ? Boolean(preview?.ok) : format === "xml";
  const familyIsFixed = format === "plantuml" || format === "erxml";

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal modal-medium" role="dialog" aria-modal="true" aria-labelledby="code-title">
        <h2 id="code-title">Add PlantUML or XML</h2>

        <div className="modal-body import-form">
          <label className="dialog-field">
            Diagram code
            <textarea
              className="dialog-code"
              value={text}
              spellCheck={false}
              placeholder={PLACEHOLDER}
              aria-label="PlantUML or diagram XML"
              onChange={(event) => setText(event.target.value)}
            />
          </label>

          <p className="props-hint">
            {format === "erxml" && preview?.ok
              ? `ER schema recognised: ${preview.entities} entit${preview.entities === 1 ? "y" : "ies"} · ${
                  preview.stats.shapes
                } shape${preview.stats.shapes === 1 ? "" : "s"} · ${
                  preview.stats.connectors
                } connector${preview.stats.connectors === 1 ? "" : "s"}.`
              : format === "plantuml" && preview?.ok
                ? `PlantUML recognised: ${FAMILY_LABELS[preview.family] || preview.family} · ${
                    preview.stats.shapes
                  } shape${preview.stats.shapes === 1 ? "" : "s"} · ${
                    preview.stats.connectors
                  } connector${preview.stats.connectors === 1 ? "" : "s"}.`
                : format === "xml"
                  ? "draw.io XML recognised — it is read when you import."
                  : format === "plantuml" || format === "erxml"
                    ? "Recognised — fix the message below to import it."
                    : text.trim()
                      ? "Not recognised yet: start PlantUML with @startuml, or paste draw.io <mxfile> / <mxGraphModel> XML, or an <erDiagram> schema."
                      : "Paste PlantUML, draw.io XML or an <erDiagram> schema above."}
          </p>

          {!familyIsFixed ? (
            <label className="dialog-field">
              Diagram type
              <select value={family} onChange={(event) => setFamily(event.target.value)}>
                <option value="auto">
                  Match this page ({FAMILY_LABELS[activeFamily] || activeFamily})
                </option>
                {DIAGRAM_TYPES.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={asNewPage}
              onChange={(event) => setAsNewPage(event.target.checked)}
            />
            Add as a new page instead of replacing this one
          </label>

          {preview && !preview.ok ? (
            <>
              <p className="dialog-error" role="alert">
                {preview.message}
              </p>
              {preview.details?.length ? (
                <pre className="dialog-details">{preview.details.slice(0, 4).join("\n")}</pre>
              ) : null}
            </>
          ) : null}

          {preview?.ok && preview.warnings.length ? (
            <div className="import-warnings">
              <strong>Skipped while reading</strong>
              <ul>
                {preview.warnings.slice(0, 6).map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
              {preview.warnings.length > 6 ? (
                <span>…and {preview.warnings.length - 6} more.</span>
              ) : null}
            </div>
          ) : null}

          {error ? (
            <>
              <p className="dialog-error" role="alert">
                {error.message}
              </p>
              {error.details?.length ? (
                <pre className="dialog-details">{error.details.slice(0, 4).join("\n")}</pre>
              ) : null}
            </>
          ) : null}
        </div>

        <div className="modal-actions">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!importable || busy}
            onClick={submit}
          >
            {busy ? "Importing…" : "Import"}
          </button>
        </div>
      </div>
    </div>
  );
}
