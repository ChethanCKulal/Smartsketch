"""Dispatch a written description to the diagram-specific parser.

Each family keeps its own rules in its own module; this module only chooses the
parser, normalises the diagram type the client asked for, and makes sure the
stats the dialog shows have the same shape for all four families.
"""

from .text_to_dfd import generate_dfd_diagram
from .text_to_diagram import generate_er_diagram
from .text_to_flowchart import generate_flowchart_diagram
from .text_to_uml import generate_uml_diagram

SUPPORTED_TYPES = ("er", "flowchart", "uml", "dfd")

TYPE_ALIASES = {
    "erd": "er",
    "entity-relationship": "er",
    "entity_relationship": "er",
    "class": "uml",
    "uml_class": "uml",
    "class_diagram": "uml",
    "data_flow": "dfd",
    "data-flow": "dfd",
    "dfd_level_0": "dfd",
}

GENERATORS = {
    "er": generate_er_diagram,
    "flowchart": generate_flowchart_diagram,
    "uml": generate_uml_diagram,
    "dfd": generate_dfd_diagram,
}


def normalize_type(value):
    raw = str(value or "er").strip().lower().replace(" ", "_")
    return TYPE_ALIASES.get(raw, raw)


def _er_details(stats):
    details = []
    if "entities" in stats:
        details.append(
            f"{stats['entities']} entit{'y' if stats['entities'] == 1 else 'ies'}"
        )
    if "attributes" in stats:
        details.append(
            f"{stats['attributes']} attribute{'' if stats['attributes'] == 1 else 's'}"
        )
    if "relationships" in stats:
        details.append(
            f"{stats['relationships']} relationship{'' if stats['relationships'] == 1 else 's'}"
        )
    return details


def generate_diagram(text, diagram_type="er"):
    """Build a canonical diagram from a description, or explain why not."""
    diagram_type = normalize_type(diagram_type)
    generator = GENERATORS.get(diagram_type)
    if generator is None:
        return {
            "ok": False,
            "error": (
                f"Text-to-diagram generation for “{diagram_type}” is not available. "
                f"Supported types: {', '.join(SUPPORTED_TYPES)}."
            ),
            "supported": sorted(SUPPORTED_TYPES),
        }

    result = generator(text)
    if result.get("ok") and isinstance(result.get("stats"), dict):
        stats = result["stats"]
        diagram = result.get("diagram") or {}
        stats.setdefault("nodes", len(diagram.get("nodes") or []))
        stats.setdefault("edges", len(diagram.get("edges") or []))
        if not stats.get("details"):
            stats["details"] = _er_details(stats)
    return result
