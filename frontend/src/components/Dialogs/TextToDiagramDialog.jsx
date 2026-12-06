import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { generateDiagram } from "../../services/api";

/**
 * Text-to-diagram generation.
 *
 * The backend reads the description with fixed rules, so the result is shown
 * with its warnings before anything is added to the canvas: a description the
 * parser could not fully read is visible, not silently turned into shapes.
 */

const TYPE_OPTIONS = [
  {
    id: "er",
    label: "ER Diagram",
    detail: "Entities, attributes and relationships",
    placeholder: "Customer has attributes: CustomerID, Name, Email. Customer places many Orders.",
    examples: [
      "Customer has attributes: CustomerID, Name, Email. Customer places many Orders.",
      "Student has attributes: StudentID, Name. Course has attributes: CourseCode, Title. Student enrolls in many Courses.",
    ],
  },
  {
    id: "flowchart",
    label: "Flowchart",
    detail: "Steps, decisions, branches and loops",
    placeholder: "Start. Enter a number. Check whether the number is even. If yes, display Even. Otherwise, display Odd. End.",
    examples: [
      "Start. Enter two numbers. Add the numbers. Display the result. End.",
      "Start. Enter a number. Check whether the number is even. If yes, display Even. Otherwise, display Odd. End.",
    ],
  },
  {
    id: "uml",
    label: "UML Class Diagram",
    detail: "Classes, members, inheritance and associations",
    placeholder: "Create a Student class with studentId and name attributes. Include registerCourse methods.",
    examples: [
      "Create a Student class with studentId, name and email attributes. Include registerCourse and viewDetails methods.",
      "Student and Teacher inherit from Person. Person has name and email attributes. Student has studentId. Teacher has teacherId.",
    ],
  },
  {
    id: "dfd",
    label: "Data Flow Diagram",
    detail: "External entities, processes, stores and data flows",
    placeholder: "A customer submits login details to the login system. The system validates the details.",
    examples: [
      "A customer submits login details to the login system. The system validates the details.",
      "A student submits registration details to the registration system. The system stores student information in the student database. The system sends confirmation to the student.",
    ],
  },
];

export default function TextToDiagramDialog({ open, onClose, onGenerated }) {
  const [description, setDescription] = useState("");
  const [diagramType, setDiagramType] = useState("er");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const textRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setError("");
    setResult(null);
    setBusy(false);
    const timer = window.setTimeout(() => textRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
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

  const type = TYPE_OPTIONS.find((option) => option.id === diagramType) || TYPE_OPTIONS[0];
  const details = result?.stats?.details || [];
  const summary =
    details.length > 0
      ? details.join(" · ")
      : `${result?.stats?.nodes ?? 0} shapes · ${result?.stats?.edges ?? 0} connectors`;

  const generate = async (event) => {
    event.preventDefault();
    if (!description.trim() || busy) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const data = await generateDiagram({ description, diagramType });
      setResult(data);
    } catch (err) {
      const warnings = err.payload?.warnings;
      if (warnings?.length) {
        setError(`${err.message} ${warnings.join(" ")}`);
      } else {
        setError(err.message || "Could not generate the diagram.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        className="modal modal-narrow ttd-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ttd-title"
        onSubmit={generate}
      >
        <h2 id="ttd-title">Text to diagram</h2>
        <p>
          Describe the diagram in plain sentences. Only what you write is used — shapes,
          members and connections that are not mentioned are never added.
        </p>

        <label className="ttd-field">
          Diagram type
          <select
            value={diagramType}
            onChange={(event) => {
              setDiagramType(event.target.value);
              setResult(null);
              setError("");
            }}
          >
            {TYPE_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
          <span className="ttd-detail">{type.detail}</span>
        </label>

        <label className="ttd-field">
          Your description
          <textarea
            ref={textRef}
            className="ttd-textarea"
            value={description}
            maxLength={6000}
            placeholder={type.placeholder}
            onChange={(event) => {
              setDescription(event.target.value);
              setError("");
              setResult(null);
            }}
            disabled={busy}
          />
        </label>

        <div className="ttd-examples" aria-label="Example descriptions">
          {type.examples.map((example) => (
            <button
              key={example}
              type="button"
              className="ttd-example"
              onClick={() => {
                setDescription(example);
                setError("");
                setResult(null);
              }}
            >
              {example.length > 64 ? `${example.slice(0, 61)}…` : example}
            </button>
          ))}
        </div>

        {error ? (
          <p className="ttd-error" role="alert">
            {error}
          </p>
        ) : null}

        {result ? (
          <div className="ttd-report" role="status">
            <strong>{result.message}</strong>
            <span className="ttd-detail">{summary}</span>
            {result.warnings?.length ? (
              <div className="ttd-warnings">
                <span>Read with warnings — check these before adding:</span>
                <ul>
                  {result.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="modal-actions">
          {result ? (
            <>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setResult(null);
                  textRef.current?.focus();
                }}
              >
                Back to edit
              </button>
              <button type="button" className="btn-primary" onClick={() => onGenerated(result)}>
                Add diagram to canvas
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={busy || !description.trim()}
              >
                <Sparkles size={15} aria-hidden="true" />
                {busy ? "Generating…" : "Generate"}
              </button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}
