"""Deterministic text-to-DFD generation.

Only what a sentence states becomes a DFD element:

* an external entity is whoever submits, receives or requests something;
* a process is a system action ("validates the details", "calculates the total");
* a data store exists only when storage is described ("stores … in the … database");
* a data flow is the data named in the sentence, from its stated source to its
  stated destination.

A flow is never invented to join two shapes the description left apart, and a
clause that cannot be read is reported instead of being turned into a bubble.
"""

import re

from .text_common import (
    clean_name,
    clauses,
    finalize,
    layered_rel,
    make_edge,
    make_node,
    slug,
    titleize,
    unique,
)

STORE_RE = re.compile(
    r"^(?P<subj>.+?)\s+(?:stores?|saves?|records?|persists?|logs?|writes?)\s+"
    r"(?P<data>.+?)\s+(?:in|into|inside|within|to)\s+(?:the\s+)?(?P<store>.+)$",
    re.I,
)
TRANSFER_RE = re.compile(
    r"^(?P<src>.+?)\s+(?:submits?|sends?|enters?|provides?|supplies?|gives?|"
    r"passes?|forwards?|transmits?|uploads?|delivers?|posts?)\s+"
    r"(?P<data>.+?)\s+(?:to|into)\s+(?:the\s+)?(?P<dst>.+)$",
    re.I,
)

SYSTEM_SUBJECTS = {
    "system", "application", "program", "software", "app", "process", "module",
    "service", "server", "platform", "it", "backend", "gateway",
}
ACTOR_WORDS = {
    "customer", "student", "user", "admin", "administrator", "teacher", "bank",
    "employee", "manager", "supplier", "vendor", "doctor", "patient", "clerk",
    "agent", "staff", "member", "buyer", "seller", "client", "guest", "operator",
    "government", "department", "company", "payment", "external",
}
KNOWN_VERBS = {
    "validate", "authenticate", "check", "calculate", "compute", "process",
    "generate", "verify", "update", "retrieve", "store", "save", "send",
    "receive", "create", "read", "delete", "record", "log", "register",
    "authorize", "encrypt", "submit", "capture", "display", "show", "return",
    "forward", "notify", "confirm", "assign", "fetch", "load", "search",
    "match", "compare", "approve", "reject", "issue", "print", "track",
    "schedule", "transfer", "deduct", "credit", "debit", "pay", "charge",
}
IRREGULAR = {"sends": "send", "has": "have", "does": "do", "goes": "go"}

# "… validates the details and stores them …" holds two system actions; the
# second half inherits the subject the sentence already named.
CONJUNCTION_RE = re.compile(
    r",\s*and\s+|\s+and\s+(?=(?:stores?|saves?|records?|sends?|validates?|checks?|"
    r"calculates?|updates?|retrieves?|creates?|generates?|processes?|verifies?|"
    r"authenticates?|logs?|writes?)\b)",
    re.I,
)
SECOND_ACTION_RE = re.compile(
    r"^(?:stores?|saves?|records?|sends?|validates?|checks?|calculates?|updates?|"
    r"retrieves?|creates?|generates?|processes?|verifies?|authenticates?|logs?|writes?)\b",
    re.I,
)


def _expand_clause(clause):
    parts = [part.strip(" .,;:") for part in CONJUNCTION_RE.split(clause) if part.strip(" .,;:")]
    expanded = []
    for part in parts:
        if SECOND_ACTION_RE.match(part):
            part = f"The system {part}"
        expanded.append(part)
    return expanded


def _base_verb(verb):
    word = str(verb or "").lower()
    if word in IRREGULAR:
        return IRREGULAR[word]
    if word in KNOWN_VERBS:
        return word
    if word.endswith("ies") and len(word) > 4:
        return f"{word[:-3]}y"
    if word.endswith(("sses", "shes", "ches", "xes", "zes")):
        return word[:-2]
    if word.endswith("s") and not word.endswith("ss"):
        return word[:-1]
    return word


def _is_actor(label):
    words = {word.lower() for word in re.split(r"[^A-Za-z]+", label) if word}
    return bool(words & ACTOR_WORDS)


def _is_system(label):
    words = {word.lower() for word in re.split(r"[^A-Za-z]+", label) if word}
    return bool(words & SYSTEM_SUBJECTS)


def _data_label(raw):
    text = re.sub(r"^(?:the|a|an|their|his|her|its|all)\s+", "", str(raw or "").strip(), flags=re.I)
    text = re.sub(r"\bdetails?\b", "details", text, flags=re.I)
    return titleize(text.strip(" .,;:"))


class DfdModel:
    def __init__(self):
        self.nodes = {}
        self.edges = []
        self.warnings = []
        self.used = set()
        self.current = None
        self.counts = {"externalEntity": 0, "dfdProcess": 0, "dataStore": 0}

    def node(self, node_type, raw_label):
        label = clean_name(raw_label, max_words=4, singular=False)
        if not label:
            return ""
        key = f"{node_type}:{label.lower()}"
        if key not in self.nodes:
            node = make_node(unique(f"{slug(node_type)}_{slug(label)}", self.used), node_type, label)
            self.nodes[key] = node
            self.counts[node_type] += 1
        return self.nodes[key]["id"]

    def flow(self, source, target, label):
        if not source or not target or source == target:
            return None
        existing = next(
            (edge for edge in self.edges if edge["source"] == source and edge["target"] == target),
            None,
        )
        if existing:
            if label and not existing["label"]:
                existing["label"] = label
            elif label and existing["label"].lower() != label.lower():
                existing["label"] = f"{existing['label']}, {label}"
            return existing
        edge = make_edge(
            unique(f"flow_{slug(source)}_{slug(target)}", self.used),
            source,
            target,
            label,
            endMarker="arrow",
        )
        self.edges.append(edge)
        return edge


def _handle_store(model, clause):
    match = STORE_RE.match(clause)
    if not match:
        return False
    data = _data_label(match.group("data"))
    store_label = clean_name(match.group("store"), max_words=4, singular=False)
    if not data or not store_label:
        model.warnings.append(f"Could not read the stored data and its store from “{clause}”.")
        return True
    process_label = titleize(f"Store {data}")
    process = model.node("dfdProcess", process_label)
    if model.current and model.current != process:
        model.flow(model.current, process, data)
    model.current = process
    store = model.node("dataStore", store_label)
    model.flow(process, store, data)
    return True


def _handle_transfer(model, clause):
    match = TRANSFER_RE.match(clause)
    if not match:
        return False
    src_raw = match.group("src").strip()
    data = _data_label(match.group("data"))
    dst_raw = match.group("dst").strip()
    if not data:
        return False

    if _is_system(src_raw) or src_raw.lower() in {"it"}:
        source = model.current
        if not source:
            source = model.node("dfdProcess", "System")
            model.current = source
    else:
        source = model.node("externalEntity", src_raw)

    if _is_actor(dst_raw):
        target = model.node("externalEntity", dst_raw)
        destination_is_process = False
    else:
        target = model.node("dfdProcess", dst_raw)
        destination_is_process = True

    if not source or not target:
        model.warnings.append(f"Could not read both ends of “{clause}”.")
        return True
    model.flow(source, target, data)
    if destination_is_process:
        model.current = target
    return True


def _split_action(clause):
    """Find the action verb in a clause: subject … verb object."""
    words = clause.split()
    for index, word in enumerate(words):
        if index == 0:
            continue
        cleaned = re.sub(r"[^A-Za-z]", "", word)
        base = _base_verb(cleaned)
        if base in KNOWN_VERBS:
            subject = " ".join(words[:index]).strip()
            obj = " ".join(words[index + 1:]).strip()
            if obj:
                return subject, base, obj
    return None


def _handle_process(model, clause):
    parts = _split_action(clause)
    if not parts:
        return False
    subject, verb, obj_raw = parts
    obj = re.sub(r"^(?:the|a|an|their|his|her|its)\s+", "", obj_raw, flags=re.I)
    obj = obj.strip(" .,;:")
    if not obj:
        return False

    label = titleize(f"{verb} {obj}")
    process = model.node("dfdProcess", label)
    if not process:
        return False

    data = "" if _is_actor(obj) else _data_label(obj)
    if model.current and model.current != process:
        model.flow(model.current, process, data)
        if not data:
            model.warnings.append(
                f"The flow into “{clean_name(label, 4, False)}” has no data name in the "
                "description, so its connector is unlabelled."
            )
    model.current = process
    if _is_system(subject):
        return True
    return True


def _flow_warnings(model):
    node_lookup = {node["id"]: node for node in model.nodes.values()}
    degree = {node_id: 0 for node_id in node_lookup}
    for edge in model.edges:
        degree[edge["source"]] = degree.get(edge["source"], 0) + 1
        degree[edge["target"]] = degree.get(edge["target"], 0) + 1
        if not edge["label"]:
            source = node_lookup.get(edge["source"], {}).get("label", edge["source"])
            target = node_lookup.get(edge["target"], {}).get("label", edge["target"])
            model.warnings.append(
                f"The flow from “{source}” to “{target}” has no data name."
            )
    for node in model.nodes.values():
        if degree.get(node["id"], 0) == 0:
            kind = {
                "externalEntity": "External entity",
                "dfdProcess": "Process",
                "dataStore": "Data store",
            }[node["type"]]
            model.warnings.append(
                f"{kind} “{node['label']}” is not connected to any data flow."
            )


def generate_dfd_diagram(text):
    model = DfdModel()
    for raw in clauses(text):
        for clause in _expand_clause(raw.strip().strip(" .;:,")):
            if not clause:
                continue
            if _handle_store(model, clause):
                continue
            if _handle_transfer(model, clause):
                continue
            if _handle_process(model, clause):
                continue
            model.warnings.append(
                f"Could not read “{clause}” as an external entity, process, data store "
                "or data flow; nothing was generated from it."
            )

    if not model.nodes:
        return finalize(
            "dfd",
            [],
            [],
            name="Generated data flow diagram",
            summary="",
            warnings=model.warnings or ["No data flow elements could be read from the description."],
            stats={},
        )

    _flow_warnings(model)
    nodes = list(model.nodes.values())
    layered_rel(nodes, model.edges)

    details = [
        f"{model.counts['externalEntity']} external "
        f"entit{'ies' if model.counts['externalEntity'] != 1 else 'y'}",
        f"{model.counts['dfdProcess']} process{'es' if model.counts['dfdProcess'] != 1 else ''}",
        f"{model.counts['dataStore']} data store{'' if model.counts['dataStore'] == 1 else 's'}",
        f"{len(model.edges)} data flow{'' if len(model.edges) == 1 else 's'}",
    ]
    return finalize(
        "dfd",
        nodes,
        model.edges,
        name="Generated data flow diagram",
        summary=(
            f"Generated {model.counts['dfdProcess']} process"
            f"{'es' if model.counts['dfdProcess'] != 1 else ''}, "
            f"{model.counts['dataStore']} data store"
            f"{'' if model.counts['dataStore'] == 1 else 's'} and "
            f"{len(model.edges)} data flow{'' if len(model.edges) == 1 else 's'}."
        ),
        warnings=model.warnings,
        stats={
            "external_entities": model.counts["externalEntity"],
            "processes": model.counts["dfdProcess"],
            "data_stores": model.counts["dataStore"],
            "flows": len(model.edges),
            "details": details,
        },
    )
