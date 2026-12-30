"""Deterministic natural-language to DFD generation.

The parser stays conservative: it creates a shape only when the sentence
identifies an actor/system, an action, a store, or an information transfer.
Ambiguous clauses become warnings instead of invented connections.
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

STORE_WRITE_RE = re.compile(
    r"^(?P<subj>.+?)\s+(?P<verb>stores?|saves?|records?|persists?|logs?|writes?)\s+"
    r"(?P<data>.+?)\s+(?:in|into|inside|within|to)\s+(?:the\s+)?(?P<store>.+)$", re.I
)
STORE_READ_RE = re.compile(
    r"^(?P<subj>.+?)\s+(?P<verb>retrieves?|reads?|fetches?|loads?|gets?|checks?|searches?|matches?)\s+"
    r"(?P<data>.+?)\s+(?:from|in)\s+(?:the\s+)?(?P<store>.+)$", re.I
)
STORE_UPDATE_RE = re.compile(
    r"^(?P<subj>.+?)\s+(?P<verb>updates?|modifies?)\s+(?:the\s+)?"
    r"(?P<store>.+?(?:database|repository|archive|store|file))$", re.I
)
TRANSFER_RE = re.compile(
    r"^(?P<src>.+?)\s+(?P<verb>submits?|sends?|enters?|provides?|supplies?|gives?|"
    r"passes?|forwards?|transmits?|uploads?|delivers?|posts?|returns?)\s+"
    r"(?P<data>.+?)\s+(?:to|into)\s+(?:the\s+)?(?P<dst>.+)$", re.I
)
PASSIVE_TRANSFER_RE = re.compile(
    r"^(?P<data>.+?)\s+(?:is|are|was|were)\s+"
    r"(?:submitted|sent|provided|supplied|given|passed|forwarded|transmitted|uploaded|delivered|posted|returned)\s+"
    r"by\s+(?P<src>.+?)\s+to\s+(?:the\s+)?(?P<dst>.+)$", re.I
)
RECEIVE_RE = re.compile(
    r"^(?P<dst>.+?)\s+(?:receives?|gets?|accepts?)\s+(?P<data>.+?)\s+"
    r"from\s+(?:the\s+)?(?P<src>.+)$", re.I
)

SYSTEM_SUBJECTS = {
    "system", "application", "program", "software", "app", "process", "module",
    "service", "server", "platform", "backend", "gateway",
}
EXTERNAL_WORDS = {
    "customer", "student", "user", "admin", "administrator", "teacher", "bank",
    "employee", "manager", "supplier", "vendor", "doctor", "patient", "clerk",
    "agent", "staff", "member", "buyer", "seller", "client", "guest", "operator",
    "government", "department", "company", "external", "gateway",
}
STORE_WORDS = {"database", "repository", "archive", "store", "file"}
KNOWN_VERBS = {
    "validate", "authenticate", "check", "calculate", "compute", "process", "generate",
    "verify", "update", "modify", "retrieve", "store", "save", "send", "receive",
    "create", "read", "delete", "record", "log", "register", "authorize", "encrypt",
    "submit", "capture", "display", "show", "return", "forward", "notify", "confirm",
    "assign", "fetch", "load", "search", "match", "compare", "approve", "reject",
    "issue", "print", "track", "schedule", "transfer", "deduct", "credit", "debit",
    "pay", "charge", "accept",
}
IRREGULAR = {"sends": "send", "has": "have", "does": "do", "goes": "go"}
ACTION_WORDS = sorted(
    KNOWN_VERBS
    | {
        "stores", "saves", "records", "retrieves", "reads", "fetches", "updates", "receives",
        "sends", "validates", "checks", "calculates", "computes", "processes", "generates",
        "verifies", "authenticates", "creates", "logs", "writes", "searches", "matches",
        "compares", "approves", "rejects", "issues", "prints", "tracks", "schedules",
        "transfers", "deducts", "credits", "debits", "pays", "charges", "accepts",
    },
    key=len,
    reverse=True,
)
ACTION_LOOKAHEAD = r"(?:" + "|".join(re.escape(word) for word in ACTION_WORDS) + r")"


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


def _words(label):
    return {word.lower() for word in re.split(r"[^A-Za-z]+", str(label or "")) if word}


def _is_system(label):
    words = _words(label)
    return bool(words & SYSTEM_SUBJECTS) or str(label or "").strip().lower() in {"it", "this"}


def _is_external(label):
    return bool(_words(label) & EXTERNAL_WORDS) and not _is_system(label)


def _is_process_subject(label):
    text = str(label or "").strip().lower()
    return _is_system(text) or text.endswith(" process") or text.startswith("the process")


def _data_label(raw):
    text = re.sub(r"^(?:the|a|an|their|his|her|its|all)\s+", "", str(raw or "").strip(), flags=re.I)
    return titleize(text.strip(" .,;:"))


def _clean_store(raw):
    return clean_name(raw, max_words=4, singular=False)


def _split_actions(clause):
    """Split comma/and-separated actions while retaining the original subject."""
    pattern = re.compile(
        rf",\s*(?=(?:{ACTION_LOOKAHEAD})\b)|\s+and\s+(?=(?:{ACTION_LOOKAHEAD})\b)", re.I
    )
    parts = [part.strip(" .,;:") for part in pattern.split(clause) if part.strip(" .,;:")]
    if len(parts) <= 1:
        return parts
    first_words = parts[0].split()
    subject = []
    for word in first_words:
        if _base_verb(re.sub(r"[^A-Za-z]", "", word)) in KNOWN_VERBS:
            break
        subject.append(word)
    prefix = " ".join(subject).strip()
    return [parts[0]] + [f"{prefix} {part}".strip() if prefix else part for part in parts[1:]]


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

    def resolve(self, raw_label, role="process"):
        label = str(raw_label or "").strip()
        generic_label = re.sub(r"^(?:the|a|an)\s+", "", label, flags=re.I).lower()

        if generic_label in {"system", "it", "this"} and self.current:
            return self.current

        if role == "external" or _is_external(label):
            return self.node("externalEntity", label)

        return self.node("dfdProcess", label)

    def flow(self, source, target, label):
        label = _data_label(label)
        if not source or not target:
            return None
        if source == target:
            self.warnings.append("A self-loop was skipped because a flow must connect two different components.")
            return None
        duplicate = next(
            (
                edge
                for edge in self.edges
                if edge["source"] == source
                and edge["target"] == target
                and edge["label"].lower() == label.lower()
            ),
            None,
        )
        if duplicate:
            return duplicate
        edge = make_edge(
            unique(f"flow_{slug(source)}_{slug(target)}_{slug(label)}", self.used),
            source,
            target,
            label,
            endMarker="arrow",
        )
        self.edges.append(edge)
        return edge


def _is_process_node(model, node_id):
    return any(node["id"] == node_id and node["type"] == "dfdProcess" for node in model.nodes.values())


def _handle_store_write(model, clause):
    match = STORE_WRITE_RE.match(clause)
    if not match:
        return False
    data = _data_label(match.group("data"))
    store = _clean_store(match.group("store"))
    if not data or not store:
        model.warnings.append(f"Could not identify the data and data store in \"{clause}\".")
        return True
    process = model.node("dfdProcess", titleize(f"{_base_verb(match.group('verb'))} {data}"))
    if model.current and model.current != process and _is_process_subject(match.group("subj")):
        model.flow(model.current, process, data)
    model.current = process
    model.flow(process, model.node("dataStore", store), data)
    return True


def _handle_store_read(model, clause):
    match = STORE_READ_RE.match(clause)
    if not match:
        return False
    data = _data_label(match.group("data"))
    store = _clean_store(match.group("store"))
    if not data or not store:
        model.warnings.append(f"Could not identify the requested data and data store in \"{clause}\".")
        return True
    process = model.node("dfdProcess", titleize(f"{_base_verb(match.group('verb'))} {data}"))
    model.flow(model.node("dataStore", store), process, data)
    model.current = process
    return True


def _handle_store_update(model, clause):
    match = STORE_UPDATE_RE.match(clause)
    if not match:
        return False
    store = _clean_store(match.group("store"))
    if not store:
        return False
    data = _data_label(" ".join(word for word in store.split() if word.lower() not in STORE_WORDS)) or store
    process = model.node("dfdProcess", titleize(f"Update {data}"))
    model.current = process
    model.flow(process, model.node("dataStore", store), data)
    return True


def _transfer_end(model, raw, role):
    text = str(raw or "").strip()
    generic_label = re.sub(r"^(?:the|a|an)\s+", "", text, flags=re.I).lower()

    if _is_external(text):
        return model.resolve(text, "external")

    if generic_label in {"system", "it", "this"} and model.current:
        return model.current

    return model.resolve(text, role)    


def _handle_transfer(model, clause):
    match = TRANSFER_RE.match(clause)
    passive = PASSIVE_TRANSFER_RE.match(clause)
    receive = RECEIVE_RE.match(clause)
    if passive:
        data = _data_label(passive.group("data"))
        source = _transfer_end(model, passive.group("src"), "external")

        target_label = passive.group("dst").strip()
        generic_target = re.sub(
            r"^(?:the|a|an)\s+", "", target_label, flags=re.I
        ).lower()

        if generic_target == "system":
            target = model.node("dfdProcess", "System")
        else:
            target = _transfer_end(model, target_label, "process")
    elif receive:
        data = _data_label(receive.group("data"))
        source = _transfer_end(model, receive.group("src"), "process")
        target = _transfer_end(model, receive.group("dst"), "external" if _is_external(receive.group("dst")) else "process")
    elif match:
        data = _data_label(match.group("data"))
        response_action = _is_process_subject(match.group("src")) and _is_external(match.group("dst"))
        source = "" if response_action and not model.current and _is_system(match.group("src")) else _transfer_end(model, match.group("src"), "process")
        target = _transfer_end(model, match.group("dst"), "external" if _is_external(match.group("dst")) else "process")
    else:
        return False
    if not data:
        model.warnings.append(f"Could not identify the information exchanged in \"{clause}\".")
        return True

    is_initial_response = (
    match
    and _is_process_subject(match.group("src"))
    and _is_external(match.group("dst"))
    and not source
    )

    if (not source and not is_initial_response) or not target:
        model.warnings.append(f"Could not identify both ends of \"{clause}\".")
        return True
    # A system response is itself an observable process. Keep the existing
    # process-to-process flow, then expose the response action before it reaches
    # an external entity (for example: Validate -> Send Confirmation -> User).
    if match and _is_process_subject(match.group("src")) and _is_external(match.group("dst")):
        action = model.node("dfdProcess", titleize(f"{_base_verb(match.group('verb'))} {data}"))
        if source and source != action:
            model.flow(source, action, data)
        source = action
        model.current = action
    model.flow(source, target, data)
    if _is_process_node(model, target):
        model.current = target
    return True


def _split_action(clause):
    words = clause.split()
    for index, word in enumerate(words):
        if index == 0:
            continue
        base = _base_verb(re.sub(r"[^A-Za-z]", "", word))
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
    if not _is_process_subject(subject):
        return False
    obj = re.sub(r"^(?:the|a|an|their|his|her|its)\s+", "", obj_raw, flags=re.I).strip(" .,;:")
    if not obj:
        return False
    process = model.node("dfdProcess", titleize(f"{verb} {obj}"))
    if not process:
        return False
    if model.current and model.current != process:
        model.flow(model.current, process, _data_label(obj))
    model.current = process
    return True


def _flow_warnings(model):
    node_lookup = {node["id"]: node for node in model.nodes.values()}
    degree = {node["id"]: 0 for node in model.nodes.values()}

    for edge in model.edges:
        degree[edge["source"]] += 1
        degree[edge["target"]] += 1

        if not edge["label"]:
            source = node_lookup.get(edge["source"], {}).get("label", edge["source"])
            target = node_lookup.get(edge["target"], {}).get("label", edge["target"])
            model.warnings.append(
                f'The flow from "{source}" to "{target}" has no meaningful data label.'
            )

    for node in model.nodes.values():
        if degree[node["id"]] == 0:
            model.warnings.append(
                f'{node["type"]} "{node["label"]}" is not connected and has no data flows.'
            )

def generate_dfd_diagram(text):
    model = DfdModel()
    for raw in clauses(text):
        for clause in _split_actions(raw):
            if _handle_store_write(model, clause):
                continue
            if _handle_store_read(model, clause):
                continue
            if _handle_store_update(model, clause):
                continue
            if _handle_transfer(model, clause):
                continue
            if _handle_process(model, clause):
                continue
            model.warnings.append(
                f"Could not read \"{clause}\" as an external entity, process, data store or data flow; nothing was generated from it."
            )

    if not model.nodes:
        return finalize(
            "dfd", [], [], name="Generated data flow diagram", summary="",
            warnings=model.warnings or ["No data flow elements could be read from the description."],
            stats={},
        )

    _flow_warnings(model)
    nodes = list(model.nodes.values())
    layered_rel(nodes, model.edges)
    details = [
        f"{model.counts['externalEntity']} external entit{'y' if model.counts['externalEntity'] == 1 else 'ies'}",
        f"{model.counts['dfdProcess']} process{'es' if model.counts['dfdProcess'] != 1 else ''}",
        f"{model.counts['dataStore']} data store{'' if model.counts['dataStore'] == 1 else 's'}",
        f"{len(model.edges)} data flow{'' if len(model.edges) == 1 else 's'}",
    ]
    return finalize(
        "dfd", nodes, model.edges, name="Generated data flow diagram",
        summary=(
            f"Generated {model.counts['dfdProcess']} process{'es' if model.counts['dfdProcess'] != 1 else ''}, "
            f"{model.counts['dataStore']} data store{'' if model.counts['dataStore'] == 1 else 's'} and "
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
