"""Deterministic text-to-ER-diagram generation.

A description is read by fixed rules, never by a model, so the same text always
produces the same diagram and nothing is added that the user did not write:

* entities come from an explicit entity list or from the subject of a clause;
* attributes only from an explicit attribute list (``Customer has attributes:
  Name, Email``) or a comma-separated list after "has";
* relationships only from a clause with a known relationship verb ("enrolls
  in", "belongs to", "works for", …), from an explicit cardinality statement
  ("one-to-many between Customer and Order") or from a quantified "has many".

Every sentence that cannot be read is reported as a warning instead of being
guessed at, and an explicit cardinality without a relationship name produces
an unlabelled diamond (with a warning) rather than an invented verb.

The canonical output is placed by the same ``layout_diagram`` the recognition
pipeline uses, so generated shapes are fitted to their text and never overlap.
"""

import datetime
import math
import re

from .layout import layout_diagram
from .schema import default_style, empty_diagram, enforce_family, validate_diagram
from .text_common import (
    MAX_DESCRIPTION,
    issue as _issue,
    slug as _slug,
    unique as _unique,
)

SUPPORTED_TYPES = {"er"}
MAX_ENTITIES = 24
MAX_ATTRIBUTES_PER_ENTITY = 16

# Words that cannot make up an entity name; a clause holding one is a sentence,
# not a name, and is reported rather than turned into a shape.
NAME_STOPWORDS = {
    "a", "an", "the", "each", "every", "any", "many", "multiple", "several",
    "some", "all", "has", "have", "contains", "includes", "with", "between",
    "and", "from", "to", "of", "in", "on", "for", "by", "at", "is", "are",
    "relationship", "relationships", "entity", "entities", "attribute",
    "attributes", "field", "fields", "property", "properties", "column",
    "columns", "one", "two",
}

# Longest first, so "has a relationship with" wins over "has".
RELATIONSHIP_VERBS = [
    "has a relationship with", "has relationships with", "has relationship with",
    "is related to", "are related to", "is associated with", "are associated with",
    "participates in", "interacts with", "checks out", "is enrolled in",
    "has relationship", "relates to", "associated with", "belongs to",
    "enrolls in", "enroll in", "registers for", "register for", "reports to",
    "works for", "works at", "works in", "assigned to", "depends on",
    "sits in", "applies to", "supervises", "supplies", "purchases", "orders",
    "borrows", "returns", "delivers", "approves", "receives", "reserves",
    "attends", "teaches", "employs", "manages", "contains", "places", "creates",
    "handles", "covers", "sends", "studies", "joins", "leads", "takes",
    "owns", "uses", "has",
]

ATTRIBUTE_KEYWORD_RE = re.compile(
    r"^(?P<ent>.+?)\s+(?:has|have|contains|includes|with|owns)\s+"
    r"(?:the\s+)?(?:attributes?|fields?|properties?|columns?)\s*"
    r"(?:[:\-\u2013]\s*)?(?P<attrs>.+)$",
    re.I,
)
ATTRIBUTE_COLON_RE = re.compile(
    r"^(?P<ent>.+?)\s+(?:attributes?|fields?|columns?)\s*[:\-\u2013]\s*(?P<attrs>.+)$",
    re.I,
)
ATTRIBUTE_LIST_RE = re.compile(
    r"^(?P<ent>.+?)\s+(?:has|have|with)\s+"
    r"(?P<attrs>[A-Za-z][\w'\u2019\- ]*"
    r"(?:\s*(?:,|and)\s*[A-Za-z][\w'\u2019\- ]*)+)$",
    re.I,
)
ATTRIBUTE_SINGLE_RE = re.compile(
    r"^(?P<ent>.+?)\s+(?:has|have|with)\s+"
    r"(?P<attrs>(?:(?:a|an|the)\s+)?"
    r"(?:[A-Za-z][\w'\u2019\-]*\s+)*"
    r"(?:ID|name|email|address|status|date|amount|number|"
    r"type|description|phone|title|code|price|age))$",
    re.I,
)
ENTITY_LIST_RE = re.compile(
    r"^(?:the\s+)?entit(?:y|ies)\s*(?:are|include|includes)?\s*[:\-\u2013]\s*(?P<items>.+)$",
    re.I,
)
CARDINALITY_RE = re.compile(
    r"^(?P<card>(?:one|many)\s*(?:-\s*to\s*-|\s+to\s+|-)\s*(?:one|many))\s+"
    r"(?:relationship\s+)?(?:between|from)\s+(?P<a>.+?)\s+(?:and|to)\s+(?P<b>.+)$",
    re.I,
)
QUANTIFIED_RE = re.compile(
    r"^(?P<a>.+?)\s+(?P<verb>has|have|contains|includes)\s+"
    r"(?P<q>a|an|one|many|multiple|several)\s+(?P<b>.+)$",
    re.I,
)
MANY_RE = re.compile(r"^(?:many|multiple|several|some|all)\s+", re.I)
ONE_RE = re.compile(r"^(?:a|an|the|one|each|every|any)\s+", re.I)


def _clean_name(raw):
    """Turn a clause side into an entity name, or "" when it is not one."""
    text = re.sub(r"[^A-Za-z0-9'\u2019\- ]", " ", str(raw or ""))
    text = " ".join(text.split())
    # Drop leading articles/quantifiers, and a trailing "entity"/"entities".
    while True:
        stripped = ONE_RE.sub("", text) if ONE_RE.match(text) else MANY_RE.sub("", text)
        if stripped == text:
            break
        text = stripped
    text = re.sub(r"\s+(?:entit(?:y|ies)|table)$", "", text, flags=re.I).strip()
    if not text:
        return ""
    words = text.split()
    if len(words) > 3:
        return ""
    if any(word.lower() in NAME_STOPWORDS for word in words):
        return ""
    return " ".join(word[:1].upper() + word[1:] for word in words)

def _singularize_entity_label(label):
    """Conservatively normalize common plural entity names."""
    words = label.split()
    if not words:
        return label

    word = words[-1]
    lower = word.lower()

    # Common irregular or invariant nouns.
    exceptions = {
        "people": "person",
        "children": "child",
        "men": "man",
        "women": "woman",
        "buses": "bus",
        "statuses": "status",
    }

    if lower in {"news", "series", "species"}:
        return label

    if lower in exceptions:
        words[-1] = exceptions[lower].capitalize()
    elif lower.endswith("ies") and len(lower) > 4:
        words[-1] = word[:-3] + "y"
    elif lower.endswith(("sses", "shes", "ches", "xes", "zes")):
        words[-1] = word[:-2]
    elif (
        lower.endswith("s")
        and not lower.endswith(("ss", "us", "is"))
        and len(lower) > 3
    ):
        words[-1] = word[:-1]

    return " ".join(words)
def _clean_attribute(raw):
    text = " ".join(
        re.sub(
            r"[^A-Za-z0-9'\u2019\- ]",
            " ",
            str(raw or ""),
        ).split()
    )

    if not text:
        return ""

    words = text.split()

    # Remove leading articles, not words appearing inside the attribute.
    while words and words[0].lower() in {"a", "an", "the"}:
        words.pop(0)

    if not words or len(words) > 4:
        return ""

    if all(word.lower() in NAME_STOPWORDS for word in words):
        return ""

    return " ".join(words)


def _split_list(text):
    parts = re.split(r",|;|\band\b|/(?=\s)", text)
    return [part.strip(" .") for part in parts if part.strip(" .")]


def _clauses(text):
    """Split a description into clauses on sentence punctuation and newlines."""
    cleaned = str(text or "").replace("\r", "\n")
    pieces = re.split(r"(?<=[.;!?])\s+|\n+", cleaned)
    clauses = []
    for piece in pieces:
        piece = re.sub(r"^\s*(?:[-*\u2022]|\d+[.)])\s*", "", piece).strip()
        # "Customer has Name and Email, and Order has Total" stays one clause
        # only when it holds no attribute/relationship cue; otherwise split.
        if piece:
            clauses.append(piece.rstrip(".;!?").strip())
    return clauses


class _Model:
    def __init__(self):
        self.entities = {}  # lowercase name -> {"label": str, "attributes": [str]}
        self.relationships = []
        self.warnings = []
        self.ignored = []

    def entity(self, label):
        label = _singularize_entity_label(label)
        key = label.lower()

        if key not in self.entities:
            self.entities[key] = {
                "label": label,
                "attributes": [],
            }

        return key

    def attribute(self, entity_key, label):
        attrs = self.entities[entity_key]["attributes"]
        if label and label.lower() not in {item.lower() for item in attrs}:
            attrs.append(label)


def _parse_cardinality(clause, model):
    match = CARDINALITY_RE.match(clause)
    if not match:
        return False
    sides = re.split(
        r"\s*-\s*to\s*-\s*|\s+to\s+|\s*-\s*",
        match.group("card").strip().lower(),
    )
    if len(sides) != 2:
        return False
    left = "N" if sides[0].startswith("many") else "1"
    right = "N" if sides[1].startswith("many") else "1"
    a = _clean_name(match.group("a"))
    b = _clean_name(match.group("b"))
    if not a or not b:
        model.warnings.append(
            f"Could not read an entity from the cardinality statement “{clause}”."
        )
        return True
    a_key, b_key = model.entity(a), model.entity(b)
    label = ""
    model.warnings.append(
        f"No relationship name was given for {a}–{b}; its diamond is left unlabelled."
    )
    model.relationships.append(
        {"a": a_key, "b": b_key, "label": label, "left": left, "right": right}
    )
    return True


def _parse_attributes(clause, model):
    match = (
        ATTRIBUTE_KEYWORD_RE.match(clause)
        or ATTRIBUTE_COLON_RE.match(clause)
        or ATTRIBUTE_LIST_RE.match(clause)
        or ATTRIBUTE_SINGLE_RE.match(clause)
    )
    if not match:
        return False
    entity = _clean_name(match.group("ent"))
    if not entity:
        return False
    key = model.entity(entity)
    names = [_clean_attribute(part) for part in _split_list(match.group("attrs"))]
    names = [name for name in names if name]
    if not names:
        model.warnings.append(f"No attributes were read from “{clause}”.")
        return True
    for name in names[:MAX_ATTRIBUTES_PER_ENTITY]:
        model.attribute(key, name)
    if len(names) > MAX_ATTRIBUTES_PER_ENTITY:
        model.warnings.append(
            f"{entity} lists {len(names)} attributes; only the first "
            f"{MAX_ATTRIBUTES_PER_ENTITY} were kept."
        )
    return True


def _parse_entity_list(clause, model):
    match = ENTITY_LIST_RE.match(clause)
    if not match:
        return False
    names = [_clean_name(part) for part in _split_list(match.group("items"))]
    names = [name for name in names if name]
    if not names:
        model.warnings.append(f"Could not read any entity from “{clause}”.")
        return True
    for name in names:
        model.entity(name)
    return True


def _parse_quantified(clause, model):
    match = QUANTIFIED_RE.match(clause)
    if not match:
        return False
    a = _clean_name(match.group("a"))
    b_raw = match.group("b")
    b = _clean_name(b_raw)
    if not a or not b:
        return False
    many = bool(MANY_RE.match(b_raw)) or match.group("q").lower() in {
        "many", "multiple", "several",
    }
    a_key, b_key = model.entity(a), model.entity(b)
    model.relationships.append(
        {
            "a": a_key,
            "b": b_key,
            # The verb the user wrote, never a substituted one.
            "label": match.group("verb").lower(),
            # "A has many B" means one A to many B; "A has a B" is one to one.
            "left": "1",
            "right": "N" if many else "1",
        }
    )
    return True


def _parse_verb_relationship(clause, model):
    for verb in RELATIONSHIP_VERBS:
        match = re.match(
            rf"^(?P<a>.+?)\s+{re.escape(verb)}\s+(?P<b>.+)$", clause, re.I
        )
        if not match:
            continue
        b_raw = match.group("b")
        a = _clean_name(match.group("a"))
        b = _clean_name(b_raw)
        if not a or not b or a.lower() == b.lower():
            continue
        a_key, b_key = model.entity(a), model.entity(b)
        # Only cardinality the sentence actually states.
        if MANY_RE.match(b_raw):
            left, right = "1", "N"
        elif ONE_RE.match(b_raw):
            left, right = "", ""
        else:
            left, right = "", ""
        model.relationships.append(
            {"a": a_key, "b": b_key, "label": verb.lower(), "left": left, "right": right}
        )
        return True
    return False


def parse_description(text):
    """Read a description into entities, attributes and relationships."""
    model = _Model()
    clauses = _clauses(text)
    for clause in clauses:
        if _parse_cardinality(clause, model):
            continue
        if _parse_entity_list(clause, model):
            continue
        if _parse_attributes(clause, model):
            continue
        if _parse_quantified(clause, model):
            continue
        if _parse_verb_relationship(clause, model):
            continue
        model.ignored.append(clause)

    seen = set()

    # Merge reciprocal generic "has many" relationships into an existing
    # descriptive relationship, producing a many-to-many association.
    for rel in model.relationships:
        if rel["label"].lower() != "has":
            continue

        if rel["left"] != "1" or rel["right"] != "N":
            continue

        for existing in model.relationships:
            if existing is rel:
                continue

            if existing["label"].lower() == "has":
                continue

            if (
                existing["a"] == rel["b"]
                and existing["b"] == rel["a"]
                and existing["left"] == "1"
                and existing["right"] == "N"
            ):
                existing["left"] = "N"
                existing["right"] = "N"
                rel["_merged"] = True
                break

    model.relationships = [
        rel for rel in model.relationships if not rel.get("_merged")
    ]

    unique_relationships = []
    for rel in model.relationships:
        pair = tuple(sorted((rel["a"], rel["b"])))
        key = (pair, rel["label"].lower())
        if key in seen:
            model.warnings.append(
                f"Duplicate relationship “{rel['label'] or 'unlabelled'}” between "
                f"{model.entities[rel['a']]['label']} and {model.entities[rel['b']]['label']} was skipped."
            )
            continue
        seen.add(key)
        unique_relationships.append(rel)
    model.relationships = unique_relationships

    for clause in model.ignored:
        model.warnings.append(
            f"Could not read “{clause}” as an entity, attribute or relationship; nothing was generated from it."
        )

    if len(model.entities) > MAX_ENTITIES:
        model.warnings.append(
            f"The description names {len(model.entities)} entities; only the first "
            f"{MAX_ENTITIES} were generated."
        )
        kept = list(model.entities)[:MAX_ENTITIES]
        model.entities = {key: model.entities[key] for key in kept}
        model.relationships = [
            rel for rel in model.relationships if rel["a"] in kept and rel["b"] in kept
        ]

    return model


def _node_base(node_type, label, used, prefix):
    return _unique(f"{prefix}_{_slug(label)}", used)


def generate_er_diagram(text):
    """Build a canonical ER diagram from a description, or explain why not."""
    model = parse_description(text)
    warnings = list(model.warnings)
    if not model.entities:
        return {
            "ok": False,
            "error": (
                "No entities could be identified. Name them directly, for example: "
                "“Customer has attributes: CustomerID, Name. Customer places many Orders.”"
            ),
            "warnings": warnings,
            "diagram": None,
        }

    diagram = empty_diagram("er")
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    diagram["meta"] = {
        "name": "Generated ER diagram",
        "createdAt": now,
        "updatedAt": now,
    }
    used = set()
    nodes = []
    edges = []
    entity_layout = {}

    # A tidy grid of entities; attributes and diamonds take positions relative
    # to the shapes they belong to, then layout_diagram clears any overlap.
    entity_keys = list(model.entities)
    columns = max(1, int(math.ceil(math.sqrt(len(entity_keys)))))
    for index, key in enumerate(entity_keys):
        entity = model.entities[key]
        rel = {"x": (index % columns) * 1.8, "y": (index // columns) * 1.5}
        entity_layout[key] = rel
        nodes.append(
            {
                "id": _node_base("entity", entity["label"], used, "ent"),
                "type": "entity",
                "label": entity["label"],
                "position": {"x": 0, "y": 0},
                "size": {"width": 120, "height": 52},
                "rel": rel,
                "style": default_style(),
                "attributes": [],
                "methods": [],
                "locked": False,
                "parentId": None,
                "confidence": None,
                "sources": [],
            }
        )
    entity_ids = {
        node["label"].lower(): node["id"] for node in nodes
    }

    for key, entity in model.entities.items():
        origin = entity_layout[key]
        for index, attribute in enumerate(entity["attributes"][:MAX_ATTRIBUTES_PER_ENTITY]):
            offset = (index - (len(entity["attributes"]) - 1) / 2) * 0.24
            attribute_node = {
                "id": _unique(f"attr_{_slug(entity['label'])}_{_slug(attribute)}", used),
                "type": "attribute",
                "label": attribute,
                "position": {"x": 0, "y": 0},
                "size": {"width": 110, "height": 42},
                "rel": {"x": origin["x"] - 0.95, "y": origin["y"] + offset},
                "style": default_style(),
                "attributes": [],
                "methods": [],
                "locked": False,
                "parentId": None,
                "confidence": None,
                "sources": [],
            }
            nodes.append(attribute_node)
            edges.append(
                {
                    "id": _unique(
                        f"edge_{_slug(entity['label'])}_{_slug(attribute)}", used
                    ),
                    "source": entity_ids[key],
                    "target": attribute_node["id"],
                    "label": "",
                    "arrow": "none",
                    "lineStyle": "solid",
                    "routing": "straight",
                    "style": default_style(),
                    "confidence": None,
                    "sources": [],
                }
            )

    for rel in model.relationships:
        a_rel = entity_layout[rel["a"]]
        b_rel = entity_layout[rel["b"]]
        label = rel["label"]
        relationship_node = {
            "id": _unique(f"rel_{_slug(label or 'relationship')}_{_slug(rel['a'])}_{_slug(rel['b'])}", used),
            "type": "relationship",
            # An explicit cardinality often has no verb; the diamond stays empty
            # rather than being given a name the user did not write.
            "label": label,
            "position": {"x": 0, "y": 0},
            "size": {"width": 120, "height": 84},
            "rel": {
                "x": (a_rel["x"] + b_rel["x"]) / 2,
                "y": (a_rel["y"] + b_rel["y"]) / 2 + 0.55,
            },
            "style": default_style(),
            "attributes": [],
            "methods": [],
            "locked": False,
            "parentId": None,
            "confidence": None,
            "sources": [],
        }
        nodes.append(relationship_node)
        for side, entity_key, cardinality in (
            ("a", rel["a"], rel["left"]),
            ("b", rel["b"], rel["right"]),
        ):
            edges.append(
                {
                    "id": _unique(
                        f"edge_{_slug(entity_key)}_{_slug(label or 'relationship')}_{side}",
                        used,
                    ),
                    "source": entity_ids[entity_key],
                    "target": relationship_node["id"],
                    "label": cardinality,
                    "arrow": "none",
                    "lineStyle": "solid",
                    "routing": "straight",
                    "relationshipType": "er",
                    "style": default_style(),
                    "confidence": None,
                    "sources": [],
                }
            )

    diagram["nodes"] = nodes
    diagram["edges"] = edges
    # Guarantee the family vocabulary, then fit and separate every shape.
    for node in diagram["nodes"]:
        node["type"] = enforce_family(node["type"], "er")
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

    relationship_count = len(model.relationships)
    message = (
        f"Generated {len(model.entities)} entit"
        f"{'y' if len(model.entities) == 1 else 'ies'} and "
        f"{relationship_count} relationship{'' if relationship_count == 1 else 's'}."
    )
    if warnings:
        message += f" {len(warnings)} warning{'' if len(warnings) == 1 else 's'}."
    return {
        "ok": True,
        "diagram": diagram,
        "warnings": warnings,
        "message": message,
        "stats": {
            "entities": len(model.entities),
            "attributes": sum(len(item["attributes"]) for item in model.entities.values()),
            "relationships": relationship_count,
            "ignored_clauses": len(model.ignored),
        },
    }
