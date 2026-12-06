from flask import Blueprint, jsonify, request

from diagram.validation import apply_fixes, validate_diagram_report

validate_bp = Blueprint("validate", __name__)

MODES = {"none", "safe", "confirmed"}


@validate_bp.post("/validate")
def validate():
    """Report errors, warnings and suggestions, optionally applying fixes.

    ``apply: "safe"`` repairs broken structure without changing meaning;
    ``apply: "confirmed"`` additionally removes connectors whose endpoints no
    longer exist, which the frontend asks the user about first.
    """
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"ok": False, "error": "Request body must be a JSON object."}), 400

    diagram = body.get("diagram")
    if not isinstance(diagram, dict):
        return jsonify({"ok": False, "error": "A diagram object is required."}), 400

    apply_mode = str(body.get("apply") or "none").strip().lower()
    if apply_mode not in MODES:
        return (
            jsonify({"ok": False, "error": "apply must be one of: none, safe, confirmed."}),
            400,
        )

    report = validate_diagram_report(diagram)
    corrected = None
    applied = []
    if apply_mode != "none":
        corrected, applied = apply_fixes(diagram, apply_mode)
        # Revalidate what would land on the canvas, so the panel never shows a
        # stale report next to corrected content.
        report = validate_diagram_report(corrected)

    payload = {**report, "corrected": corrected, "applied": applied}
    return jsonify(payload)
