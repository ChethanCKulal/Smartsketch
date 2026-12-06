"""Shared text-preprocessing and canonical-output helpers for text-to-diagram.

Every generator reads a description with fixed rules (never a model), so the
same text always produces the same diagram and nothing appears that the user
did not write. The helpers here are the parts all four parsers need: sentence
splitting, name/list cleaning, stable ids, canonical node/edge builders, the
layered arrangement used for a readable first pass, and the final validation.
"""

import datetime
import re

from .layout import layout_diagram
from .schema import default_style, empty_diagram, enforce_family, validate_diagram

MAX_DESCRIPTION = 6000

# Words that cannot make up a shape's name; a phrase holding one is a sentence,
# not a name, and is reported rather than turned into a shape.
NAME_STOPWORDS = {
    "a", "an", "the", "each", "every", "any", "many", "multiple", "several",
    "some", "all", "has", "have", "contains", "includes", "with", "between",
    "and", "from", "to", "of", "in", "on", "for", "by", "at", "is", "are",
    "relationship", "relationships", "entity", "entities", "attribute",
    "attributes", "field", "fields", "property", "properties", "column",
    "columns", "one", "two", "class", "classes", "interface",
}

_LEAD_ARTICLE_RE = re.compile(
    r"^(?:a|an|the|each|every|all|any|many|multiple|several|some|one)\s+", re.I
)
_SYSTEM_SUBJECT_RE = re.compile(
    r"^(?:the|this|our|a)\s+(?:system|application|program|software|app|process|"
    r"module|service|server|platform)\s+",
    re.I,
)
_PRONOUN_SUBJECT_RE = re.compile(r"^(?:it|they|this|that)\s+", re.I)
_TRAILING_KIND_RE = re.compile(
    r"\s+(?:class(?:es)?|interface|entit(?:y|ies)|table)$", re.I
)


def issue(code, message, **extra):
    return {"code": code, "message": message, **extra}


def slug(text):
    value = re.sub(r"[^a-z0-9]+", "_", str(text or "").lower()).strip("_")
    return value or "item"


def unique(base, used):
    """A stable unique id: the first use keeps the plain slug."""
    candidate = base
    suffix = 2
    while candidate in used:
        candidate = f"{base}_{suffix}"
        suffix += 1
    used.add(candidate)
    return candidate


def clauses(text):
    """Split a description into sentences, keeping the words that matter.

    Punctuation is normalised without rewriting the sentence: bullets and
    numbering are dropped so a list reads as separate steps.
    """
    cleaned = str(text or "").replace("\r", "\n")
    pieces = re.split(r"(?<=[.!?])\s+|\n+|;\s*", cleaned)
    result = []
    for piece in pieces:
        piece = re.sub(r"^\s*(?:[-*\u2022]|\d+[.)])\s*", "", piece).strip()
        piece = piece.rstrip(" .,;!").strip()
        if piece:
            result.append(piece)
    return result


def split_list(text):
    parts = re.split(r",|;|\band\b|&|/(?=\s)", str(text or ""))
    return [part.strip(" .") for part in parts if part.strip(" .")]


def titleize(text):
    text = " ".join(str(text or "").split())
    if not text:
        return ""
    return text[0].upper() + text[1:]


def singularize(label):
    """Conservatively normalise common plural names (Courses -> Course)."""
    words = str(label or "").split()
    if not words:
        return label
    word = words[-1]
    lower = word.lower()
    exceptions = {
        "people": "Person", "children": "Child", "men": "Man", "women": "Woman",
        "buses": "Bus", "statuses": "Status",
    }
    if lower in {"news", "series", "species"}:
        return label
    if lower in exceptions:
        words[-1] = exceptions[lower]
    elif lower.endswith("ies") and len(lower) > 4:
        words[-1] = word[:-3] + "y"
    elif lower.endswith(("sses", "shes", "ches", "xes", "zes")):
        words[-1] = word[:-2]
    elif lower.endswith("s") and not lower.endswith(("ss", "us", "is")) and len(lower) > 3:
        words[-1] = word[:-1]
    return " ".join(words)


def strip_system_subject(text):
    """Drop \"the system\" / \"it\" and leading connectives from a clause."""
    text = " ".join(str(text or "").split()).strip(" .;:,")
    text = re.sub(
        r"^(?:and|then|next|after that|finally|now|also|however)\b[,:]?\s*",
        "",
        text,
        flags=re.I,
    )
    text = _SYSTEM_SUBJECT_RE.sub("", text)
    text = _PRONOUN_SUBJECT_RE.sub("", text)
    return text.strip(" .;:,")


def clean_name(raw, max_words=3, singular=True):
    """Turn a clause side into a shape name, or "" when it is not one."""
    text = re.sub(r"[^A-Za-z0-9'\u2019\- ]", " ", str(raw or ""))
    text = " ".join(text.split())
    while True:
        match = _LEAD_ARTICLE_RE.match(text)
        if not match:
            break
        text = text[match.end():]
    text = _TRAILING_KIND_RE.sub("", text).strip()
    if not text:
        return ""
    words = text.split()
    if len(words) > max_words:
        return ""
    if any(word.lower() in NAME_STOPWORDS for word in words):
        return ""
    label = " ".join(word[:1].upper() + word[1:] for word in words)
    return singularize(label) if singular else label


def quantifier_of(raw):
    """The multiplicity a determiner states, or "" when it states none."""
    text = str(raw or "").strip().lower()
    if re.match(r"^(?:many|multiple|several|all)\b", text):
        return "0..*"
    if text.startswith("*"):
        return "*"
    if re.match(r"^(?:a|an|the|one|each|every|any|single)\b", text):
        return "1"
    return ""


def make_node(node_id, node_type, label, rel=None, attributes=None, methods=None):
    return {
        "id": node_id,
        "type": node_type,
        "label": label,
        "position": {"x": 0, "y": 0},
        "size": {"width": 150, "height": 52},
        "rel": rel or {"x": 0.0, "y": 0.0},
        "style": default_style(),
        "attributes": list(attributes or []),
        "methods": list(methods or []),
        "locked": False,
        "parentId": None,
        "confidence": None,
        "sources": [],
    }


def make_edge(edge_id, source, target, label="", **extra):
    start_marker = extra.pop("startMarker", "none")
    end_marker = extra.pop("endMarker", "arrow")
    arrow = extra.pop("arrow", None)
    if arrow is None:
        has_start = start_marker not in (None, "", "none")
        has_end = end_marker not in (None, "", "none")
        arrow = "both" if has_start and has_end else "backward" if has_start else "forward" if has_end else "none"
    edge = {
        "id": edge_id,
        "source": source,
        "target": target,
        "label": label,
        "arrow": arrow,
        "lineStyle": "solid",
        "routing": "straight",
        "startMarker": start_marker,
        "endMarker": end_marker,
        "style": default_style(),
        "confidence": None,
        "sources": [],
    }
    edge.update(extra)
    return edge


def layered_rel(nodes, edges, back_edge_ids=()):
    """Arrange shapes in rows by flow depth, so the first pass reads downward.

    A back edge (a loop) does not push its target down; every other edge puts
    its target at least one row below its source.
    """
    ids = [node["id"] for node in nodes]
    depth = {node_id: 0 for node_id in ids}
    for _ in range(len(ids) + 1):
        changed = False
        for edge in edges:
            if edge.get("id") in back_edge_ids:
                continue
            source, target = edge.get("source"), edge.get("target")
            if source in depth and target in depth and depth[target] < depth[source] + 1:
                depth[target] = depth[source] + 1
                changed = True
        if not changed:
            break
    rows = {}
    for node_id in ids:
        rows.setdefault(depth[node_id], []).append(node_id)
    width = max((len(row) for row in rows.values()), default=1)
    for row_depth, row in rows.items():
        for index, node_id in enumerate(row):
            offset = (index - (len(row) - 1) / 2) * (max(1.0, width / max(1, len(row))) * 0.7)
            node = next(item for item in nodes if item["id"] == node_id)
            node["rel"] = {"x": offset, "y": float(row_depth) * 1.4}
    return rows


def finalize(diagram_type, nodes, edges, *, name, summary, warnings, stats):
    """Validate, place and package a generated diagram in the canonical shape."""
    if not nodes:
        return {
            "ok": False,
            "error": (
                "No diagram elements could be identified. Describe the steps, "
                "classes or data flows directly instead of the picture."
            ),
            "warnings": warnings,
            "diagram": None,
        }

    diagram = empty_diagram(diagram_type)
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    diagram["meta"] = {"name": name, "createdAt": now, "updatedAt": now}
    for node in nodes:
        node["type"] = enforce_family(node["type"], diagram_type)
        node.pop("rel_backup", None)
    diagram["nodes"] = nodes
    diagram["edges"] = edges
    layout_diagram(diagram)

    ok, errors = validate_diagram(diagram)
    if not ok:
        return {
            "ok": False,
            "error": "The generated diagram did not pass validation.",
            "details": errors,
            "warnings": warnings,
            "diagram": None,
        }

    message = summary
    if warnings:
        message += f" {len(warnings)} warning{'' if len(warnings) == 1 else 's'}."
    details = list(stats.pop("details", []))
    return {
        "ok": True,
        "diagram": diagram,
        "warnings": warnings,
        "message": message,
        "stats": {"nodes": len(nodes), "edges": len(edges), **stats, "details": details},
    }
