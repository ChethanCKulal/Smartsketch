import logging

from flask import Blueprint, jsonify, request

from diagram.text_common import MAX_DESCRIPTION
from diagram.text_generator import SUPPORTED_TYPES, generate_diagram, normalize_type

generate_bp = Blueprint("generate", __name__)

log = logging.getLogger(__name__)


@generate_bp.post("/generate-diagram")
def generate_diagram_route():
    """Turn a natural-language description into an editable canonical diagram."""
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"ok": False, "error": "Request body must be a JSON object."}), 400

    description = body.get("description", body.get("text"))
    if not isinstance(description, str) or not description.strip():
        return jsonify({"ok": False, "error": "Describe the diagram in a sentence or two."}), 400
    if len(description) > MAX_DESCRIPTION:
        return (
            jsonify({"ok": False, "error": f"Descriptions are limited to {MAX_DESCRIPTION} characters."}),
            400,
        )

    diagram_type = normalize_type(body.get("diagram_type") or "er")
    if diagram_type not in SUPPORTED_TYPES:
        return (
            jsonify(
                {
                    "ok": False,
                    "error": (
                        f"Text-to-diagram generation for “{diagram_type}” is not available. "
                        f"Supported types: {', '.join(sorted(SUPPORTED_TYPES))}."
                    ),
                    "supported": sorted(SUPPORTED_TYPES),
                }
            ),
            422,
        )

    try:
        result = generate_diagram(description, diagram_type)
    except Exception:  # noqa: BLE001 - a parser bug must not crash the request
        log.exception("Text-to-diagram generation failed for type %s", diagram_type)
        return (
            jsonify(
                {
                    "ok": False,
                    "error": (
                        "The description could not be processed. Try rephrasing it "
                        "as short, direct sentences."
                    ),
                }
            ),
            500,
        )

    if not result.get("ok"):
        return jsonify(result), 422
    return jsonify(result)
