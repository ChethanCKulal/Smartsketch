"""Deterministic text-to-UML-class-diagram generation.

Classes, their attributes and methods, inheritance, association, aggregation,
composition and dependency are read from explicit wording only:

* a class comes from "Create a Student class", "Class Student", or from a name
  used in an inheritance/association sentence;
* attributes and methods come from a clause that names them as such — a method
  is never guessed from an attribute name;
* inheritance needs "inherits from", "extends", "is a subclass of", …;
* composition needs "is composed of"/"consists of"; aggregation needs
  "contains"/"holds"; anything else stays an association;
* multiplicity is only written when a determiner states it ("a" = 1,
  "many" = 0..*), never invented.

Unreadable clauses are reported as warnings rather than turned into shapes.
"""

import re

from .text_common import (
    clean_name,
    clauses,
    finalize,
    layered_rel,
    make_edge,
    make_node,
    quantifier_of,
    slug,
    split_list,
    unique,
)

CLASS_CREATE_RE = re.compile(
    r"^(?:create|add|define|declare|model|introduce|design)\s+"
    r"(?:(?:a|an|the)\s+)?(?P<names>.+?)\s+"
    r"(?P<kind>class|classes|interface|interfaces)\b(?P<rest>.*)$",
    re.I,
)
CLASS_LEAD_RE = re.compile(r"^(?:the\s+)?(?P<kind>class|interface)\s+(?P<rest>.+)$", re.I)
CLASS_PLURAL_RE = re.compile(r"^(?P<names>[A-Za-z][A-Za-z0-9' \-]*?)\s+class(?:es)?$", re.I)

ATTR_TAIL_RE = re.compile(
    r"^(?P<cls>.+?)\s+(?:has|have|with|includes?|contains?)\s+"
    r"(?P<items>.+?)\s+(?:as\s+)?(?:attributes?|fields?|properties?)$",
    re.I,
)
METHOD_TAIL_RE = re.compile(
    r"^(?P<cls>.+?)\s+(?:has|have|with|includes?|contains?)\s+"
    r"(?P<items>.+?)\s+(?:as\s+)?(?:methods?|operations?|functions?)$",
    re.I,
)
ATTR_DECL_RE = re.compile(
    r"^(?P<cls>.+?)\s+(?:has|have|with|includes?|contains?)\s+(?:the\s+)?"
    r"(?:attributes?|fields?|properties?)\s*[:\-\u2013]?\s*(?P<items>.+)$",
    re.I,
)
METHOD_DECL_RE = re.compile(
    r"^(?P<cls>.+?)\s+(?:has|have|with|includes?|contains?)\s+(?:the\s+)?"
    r"(?:methods?|operations?|functions?)\s*[:\-\u2013]?\s*(?P<items>.+)$",
    re.I,
)
BARE_MEMBER_RE = re.compile(
    r"^(?:include|includes|including|with|add|adds|and)\s+(?P<fragment>.+)$", re.I
)

MEMBER_SEGMENT_RE = re.compile(
    r"(?P<items>[^.;]+?)\s+(?:as\s+)?"
    r"(?P<kind>attributes?|fields?|properties?|methods?|operations?|functions?)\b",
    re.I,
)

INHERIT_RE = re.compile(
    r"^(?P<children>.+?)\s+(?:"
    r"inherit(?:s)?\s+from|extend(?:s)?|"
    r"is\s+a\s+(?:type|kind)\s+of|are\s+(?:types|kinds)\s+of|"
    r"is\s+derived\s+from|are\s+derived\s+from|"
    r"is\s+a\s+subclass\s+of|are\s+subclasses\s+of|subclass(?:es)?\s+of"
    r")\s+(?P<parent>.+)$",
    re.I,
)

# (verb phrase, relationship kind, direction) — longest first so "is composed of"
# wins over "is", and "enrolls in" over "enrolls".
ASSOCIATIONS = [
    ("is made up of", "composition", "forward"),
    ("are made up of", "composition", "forward"),
    ("is composed of", "composition", "forward"),
    ("are composed of", "composition", "forward"),
    ("consists of", "composition", "forward"),
    ("consist of", "composition", "forward"),
    ("is part of", "aggregation", "reverse"),
    ("are part of", "aggregation", "reverse"),
    ("is enrolled in", "association", "forward"),
    ("is registered in", "association", "forward"),
    ("is taught by", "association", "reverse"),
    ("is employed by", "association", "reverse"),
    ("is supervised by", "association", "reverse"),
    ("is assigned to", "association", "forward"),
    ("is associated with", "association", "forward"),
    ("is related to", "association", "forward"),
    ("participates in", "association", "forward"),
    ("enrolls in", "association", "forward"),
    ("enroll in", "association", "forward"),
    ("registers for", "association", "forward"),
    ("register for", "association", "forward"),
    ("reports to", "association", "forward"),
    ("belongs to", "association", "forward"),
    ("works for", "association", "forward"),
    ("works at", "association", "forward"),
    ("depends on", "dependency", "forward"),
    ("depend on", "dependency", "forward"),
    ("requires", "dependency", "forward"),
    ("require", "dependency", "forward"),
    ("supervises", "association", "forward"),
    ("supervise", "association", "forward"),
    ("employs", "association", "forward"),
    ("employ", "association", "forward"),
    ("teaches", "association", "forward"),
    ("teach", "association", "forward"),
    ("manages", "association", "forward"),
    ("manage", "association", "forward"),
    ("contains", "aggregation", "forward"),
    ("contain", "aggregation", "forward"),
    ("holds", "aggregation", "forward"),
    ("hold", "aggregation", "forward"),
    ("includes", "aggregation", "forward"),
    ("include", "aggregation", "forward"),
    ("places", "association", "forward"),
    ("place", "association", "forward"),
    ("orders", "association", "forward"),
    ("order", "association", "forward"),
    ("owns", "association", "forward"),
    ("own", "association", "forward"),
    ("uses", "dependency", "forward"),
    ("use", "dependency", "forward"),
    ("has", "association", "forward"),
    ("have", "association", "forward"),
]

_ASSOCIATION_PATTERN = "|".join(
    re.escape(phrase) for phrase, _kind, _direction in sorted(ASSOCIATIONS, key=lambda item: -len(item[0]))
)
ASSOCIATION_RE = re.compile(
    rf"^(?P<a>.+?)\s+(?P<verb>{_ASSOCIATION_PATTERN})\s+(?P<b>.+)$", re.I
)
VERB_INFO = {phrase.lower(): (kind, direction) for phrase, kind, direction in ASSOCIATIONS}

UML_EDGE_STYLE = {
    "association": {"startMarker": "none", "endMarker": "none", "lineStyle": "solid"},
    "inheritance": {"startMarker": "none", "endMarker": "hollowTriangle", "lineStyle": "solid"},
    "aggregation": {"startMarker": "hollowDiamond", "endMarker": "none", "lineStyle": "solid"},
    "composition": {"startMarker": "diamond", "endMarker": "none", "lineStyle": "solid"},
    "dependency": {"startMarker": "none", "endMarker": "openArrow", "lineStyle": "dashed"},
}


class UmlModel:
    def __init__(self):
        self.classes = {}
        self.order = []
        self.edges = []
        self.warnings = []
        self.used = set()
        self.last_class = None
        self.relationships = 0

    def cls(self, name, node_type="class"):
        key = name.lower()
        if key not in self.classes:
            node = make_node(
                unique(f"cls_{slug(name)}", self.used), node_type, name
            )
            self.classes[key] = node
            self.order.append(key)
        self.last_class = key
        return key

    def add_members(self, key, attributes=(), methods=()):
        node = self.classes[key]
        for value in attributes:
            text = str(value).strip()
            if text and text.lower() not in {item.lower() for item in node["attributes"]}:
                node["attributes"].append(text)
        for value in methods:
            text = str(value).strip()
            if text and not text.endswith("()"):
                text = f"{text}()"
            if text and text.lower() not in {item.lower() for item in node["methods"]}:
                node["methods"].append(text)

    def relate(self, source, target, kind, label="", source_mult="", target_mult=""):
        if not source or not target or source == target:
            return
        if source not in self.classes or target not in self.classes:
            return
        style = UML_EDGE_STYLE[kind]
        pair = tuple(sorted((self.classes[source]["id"], self.classes[target]["id"])))
        for edge in self.edges:
            if (
                tuple(sorted((edge["source"], edge["target"]))) == pair
                and edge.get("relationshipType") == kind
                and edge.get("label", "").lower() == label.lower()
            ):
                self.warnings.append(
                    f"The {kind} between {self.classes[source]['label']} and "
                    f"{self.classes[target]['label']} was already described; the repeat was skipped."
                )
                return
        edge = make_edge(
            unique(f"e_{slug(source)}_{slug(target)}_{kind}", self.used),
            self.classes[source]["id"],
            self.classes[target]["id"],
            label,
            relationshipType=kind,
            sourceMultiplicity=source_mult,
            targetMultiplicity=target_mult,
            **style,
        )
        if kind == "dependency":
            edge["label"] = label
        self.edges.append(edge)
        self.relationships += 1


def _class_name(raw):
    text = str(raw or "").strip()
    if not text:
        return ""
    # A modal verb ("Student can enroll in …") belongs to the sentence, not the name.
    text = re.sub(r"\s+can\b", "", text, flags=re.I)
    return clean_name(text, max_words=3)


def _member_items(raw):
    items = []
    for part in split_list(raw):
        text = " ".join(part.split())
        text = re.sub(r"^(?:and|with|including|include|has|have)\s+", "", text, flags=re.I)
        text = text.strip(" .;:")
        if text:
            items.append(text)
    return items


def _parse_fragment(model, fragment, key, default_kind=None):
    """Read \"…, … attributes and …() methods\" and attach it to one class."""
    fragment = re.sub(r"^(?:with|including|include|includes|has|have|and)\s+", "", fragment.strip(), flags=re.I)
    matches = list(MEMBER_SEGMENT_RE.finditer(fragment))
    if not matches:
        if default_kind and fragment:
            items = _member_items(fragment)
            if default_kind == "attributes":
                model.add_members(key, attributes=items)
            else:
                model.add_members(key, methods=items)
            return True
        return False
    handled = 0
    for match in matches:
        items = _member_items(match.group("items"))
        kind = match.group("kind").lower()
        if kind.startswith("method") or kind.startswith("operation") or kind.startswith("function"):
            model.add_members(key, methods=items)
        else:
            model.add_members(key, attributes=items)
        handled += len(items)
    return handled > 0


def _parse_member_clause(model, clause):
    """A clause that only lists members attaches to the class last mentioned."""
    bare = BARE_MEMBER_RE.match(clause)
    if bare and model.last_class:
        if _parse_fragment(model, bare.group("fragment"), model.last_class):
            return True
    for regex, kind in ((ATTR_TAIL_RE, "attributes"), (METHOD_TAIL_RE, "methods")):
        match = regex.match(clause)
        if not match:
            continue
        key = _class_key(model, match.group("cls"))
        if not key:
            continue
        items = _member_items(match.group("items"))
        if kind == "attributes":
            model.add_members(key, attributes=items)
        else:
            model.add_members(key, methods=items)
        return True
    for regex, kind in ((ATTR_DECL_RE, "attributes"), (METHOD_DECL_RE, "methods")):
        match = regex.match(clause)
        if not match:
            continue
        key = _class_key(model, match.group("cls"))
        if not key:
            continue
        items = _member_items(match.group("items"))
        if kind == "attributes":
            model.add_members(key, attributes=items)
        else:
            model.add_members(key, methods=items)
        return True
    return False


def _class_key(model, raw):
    name = _class_name(raw)
    if not name:
        return ""
    return model.cls(name)


def _parse_class_declaration(model, clause):
    match = CLASS_CREATE_RE.match(clause) or CLASS_LEAD_RE.match(clause)
    if not match:
        plural = CLASS_PLURAL_RE.match(clause)
        if not plural:
            return False
        created = []
        for part in split_list(plural.group("names")):
            name = _class_name(part)
            if name:
                created.append(model.cls(name))
        if not created:
            return False
        return True
    names = match.group("names") if "names" in match.groupdict() else None
    rest = match.group("rest") or ""
    if names is None:
        # "Class Student has attributes: …"
        names = rest
        rest = ""
        head = re.split(r"\s+(?:has|have|with|includes?|contains?)\b", names, maxsplit=1, flags=re.I)
        names = head[0]
        rest = head[1] if len(head) > 1 else ""
    created = []
    for part in split_list(names):
        name = _class_name(part)
        if name:
            created.append(model.cls(name))
    if not created:
        model.warnings.append(f"Could not read a class name from “{clause}”.")
        return True
    if rest.strip():
        _parse_fragment(model, rest, created[-1])
    return True


def _parse_inheritance(model, clause):
    match = INHERIT_RE.match(clause)
    if not match:
        return False
    parent = _class_name(match.group("parent"))
    if not parent:
        model.warnings.append(f"Could not read the parent class from “{clause}”.")
        return True
    parent_key = model.cls(parent)
    children = [_class_name(part) for part in split_list(match.group("children"))]
    children = [child for child in children if child]
    if not children:
        model.warnings.append(f"Could not read the child class from “{clause}”.")
        return True
    for child in children:
        child_key = model.cls(child)
        model.relate(child_key, parent_key, "inheritance")
    return True


LEAD_DETERMINER_RE = re.compile(
    r"^(a|an|the|each|every|any|many|multiple|several|all|one)\s+", re.I
)


def _parse_association(model, clause):
    # The leading determiner is multiplicity, not part of a class name; without
    # removing it "An Order is composed of …" would read "Order" as the verb.
    determiner = ""
    lead = LEAD_DETERMINER_RE.match(clause)
    if lead:
        determiner = lead.group(1)
        clause = clause[lead.end():]
    match = ASSOCIATION_RE.match(clause)
    if not match:
        return False
    a_raw, b_raw = match.group("a"), match.group("b")
    verb_lower = match.group("verb").lower()

    # "Student has studentId" is one attribute; "Student has many Courses" is a
    # relationship. A bare singular word after has/have states an attribute.
    bare = b_raw.strip()
    if (
        verb_lower in ("has", "have")
        and model.last_class
        and bare
        and " " not in bare
        and bare[0].isalpha()
        and not bare.lower().endswith(("s", "data"))
    ):
        key = _class_key(model, a_raw)
        if key:
            model.add_members(key, attributes=[bare])
            return True

    a_name = _class_name(a_raw)
    b_name = _class_name(b_raw)
    if not a_name or not b_name or a_name.lower() == b_name.lower():
        return False
    kind, direction = VERB_INFO[verb_lower]
    verb = re.sub(r"^(?:can|is|are)\s+", "", match.group("verb").strip(), flags=re.I)
    a_key = model.cls(a_name)
    b_key = model.cls(b_name)

    subject_mult = quantifier_of(determiner) or quantifier_of(a_raw)
    object_mult = quantifier_of(b_raw)
    if kind in ("aggregation", "composition") and object_mult == "":
        # "Department contains Employees" states no multiplicity; leave it blank.
        object_mult = ""
    source_mult, target_mult = subject_mult, object_mult
    if direction == "reverse":
        source, target = b_key, a_key
        source_mult, target_mult = object_mult, subject_mult
    else:
        source, target = a_key, b_key

    label = "" if kind in ("inheritance",) else verb
    if kind == "association" and verb in ("has", "have"):
        label = "has"
    model.relate(source, target, kind, label, source_mult, target_mult)
    return True


def generate_uml_diagram(text):
    model = UmlModel()
    for raw in clauses(text):
        clause = raw.strip()
        if not clause:
            continue
        if _parse_inheritance(model, clause):
            continue
        if _parse_class_declaration(model, clause):
            continue
        if _parse_member_clause(model, clause):
            continue
        if _parse_association(model, clause):
            continue
        model.warnings.append(
            f"Could not read “{clause}” as a class, member, inheritance or association; "
            "nothing was generated from it."
        )

    if not model.classes:
        return finalize(
            "uml",
            [],
            [],
            name="Generated UML class diagram",
            summary="",
            warnings=model.warnings or ["No classes could be read from the description."],
            stats={},
        )

    nodes = [model.classes[key] for key in model.order]

    # Parents sit above their children: compute depth on the inheritance edges
    # reversed, and on the other relationships as written.
    layout_edges = []
    for edge in model.edges:
        if edge.get("relationshipType") == "inheritance":
            layout_edges.append({"id": edge["id"], "source": edge["target"], "target": edge["source"]})
        else:
            layout_edges.append({"id": edge["id"], "source": edge["source"], "target": edge["target"]})
    layered_rel(nodes, layout_edges)

    attributes = sum(len(node["attributes"]) for node in nodes)
    methods = sum(len(node["methods"]) for node in nodes)
    details = [
        f"{len(nodes)} class{'es' if len(nodes) != 1 else ''}",
        f"{attributes} attribute{'' if attributes == 1 else 's'}",
        f"{methods} method{'' if methods == 1 else 's'}",
        f"{model.relationships} relationship{'' if model.relationships == 1 else 's'}",
    ]
    return finalize(
        "uml",
        nodes,
        model.edges,
        name="Generated UML class diagram",
        summary=(
            f"Generated {len(nodes)} class{'es' if len(nodes) != 1 else ''} and "
            f"{model.relationships} relationship{'' if model.relationships == 1 else 's'}."
        ),
        warnings=model.warnings,
        stats={
            "classes": len(nodes),
            "attributes": attributes,
            "methods": methods,
            "relationships": model.relationships,
            "details": details,
        },
    )
