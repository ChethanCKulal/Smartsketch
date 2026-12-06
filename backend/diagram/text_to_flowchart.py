"""Deterministic text-to-flowchart generation.

The description is read clause by clause with fixed rules; nothing is added
that the user did not write. A clause is placed on the flow in the order it was
written, and the sequencer keeps enough state to honour branches and loops:

* a terminator for "start"/"begin" and "end"/"stop";
* an input parallelogram for "enter", "read", "submit", …
* a document shape for "generate a report/invoice/…";
* an output parallelogram for "display", "print", "show", …
* a decision diamond for "check whether …", "is …?", "if …";
* a rectangle for any other action;
* "If yes / otherwise" sentences attach to the open decision and keep their
  Yes/No labels on the edges;
* "while / for / repeat until" creates a decision with a backward edge.

A description with no explicit start or end still gets the standard terminators,
and the response says so instead of presenting them as the user's own words.
"""

import re

from .text_common import (
    clauses,
    finalize,
    layered_rel,
    make_edge,
    make_node,
    slug,
    strip_system_subject,
    titleize,
    unique,
)

START_RE = re.compile(
    r"^(?:start|begin|start of (?:the )?(?:process|program|flowchart)|"
    r"the process (?:starts|begins)|process (?:starts|begins))$",
    re.I,
)
END_RE = re.compile(
    r"^(?:end|stop|finish|terminate|end of (?:the )?(?:process|program|flowchart)|"
    r"the process (?:ends|finishes)|process (?:ends|finishes))$",
    re.I,
)

CHECK_RE = re.compile(
    r"^(?:check|checks|determine|determines|verify|verifies|test|tests|"
    r"find out|see|confirm|confirms|decide|decides|ensure|ensures)\s+"
    r"(?:whether|if)\s+(?P<cond>.+)$",
    re.I,
)
IF_ACTION_RE = re.compile(r"^if\s+(?P<cond>.+?)\s*,\s*(?P<action>.+)$", re.I)
QUESTION_RE = re.compile(r"\?$")

YES_WORDS = (
    r"yes|it is valid|valid|true|correct|okay|ok|successful|success|"
    r"the answer is yes|it succeeds"
)
NO_WORDS = (
    r"no|it is not valid|not valid|invalid|false|incorrect|fail|fails|failed|"
    r"failure|the answer is no|it fails"
)
BRANCH_YES_RE = re.compile(
    rf"^(?:if\s+)?(?:{YES_WORDS})\b\s*[,:\-\u2013]?\s*(?P<rest>.*)$", re.I
)
BRANCH_NO_RE = re.compile(
    rf"^(?:if\s+)?(?:{NO_WORDS})\b\s*[,:\-\u2013]?\s*(?P<rest>.*)$", re.I
)
ELSE_RE = re.compile(r"^(?:otherwise|else)\b\s*[,:\-\u2013]?\s*(?P<rest>.*)$", re.I)

LOOP_RE = re.compile(
    r"^(?P<kind>while|for each|for every|for|repeat until|repeat while|until)\s+"
    r"(?P<cond>.+?)(?:\s*[,:]\s*(?P<body>.+))?$",
    re.I,
)

INPUT_RE = re.compile(
    r"^(?:enter|enters|input|inputs|read|reads|get|gets|receive|receives|"
    r"accept|accepts|type|types|submit|submits|provide|provides|upload|uploads|"
    r"prompt for|prompts for|ask for|asks for|collect|collects)\b",
    re.I,
)
OUTPUT_RE = re.compile(
    r"^(?:display|displays|print|prints|show|shows|output|outputs|write out|"
    r"writes|render|renders|present|presents|report|reports|return|returns|"
    r"emit|emits|notify|notifies)\b",
    re.I,
)
DOCUMENT_RE = re.compile(
    r"^(?:generate|generates|create|creates|produce|produces|prepare|prepares|"
    r"write|writes|issue|issues|print|prints|draw|draws)\s+"
    r"(?:a|an|the)?\s*(?:.*\b)?"
    r"(report|document|invoice|receipt|certificate|letter|form|summary|bill)\b",
    re.I,
)
CONDITION_START_RE = re.compile(r"^(?:if|when|whether)\b", re.I)

ACTION_VERB_RE = re.compile(
    r"^(?:then\s+)?(?:display|print|show|output|increment|decrement|add|subtract|"
    r"multiply|divide|update|set|calculate|compute|store|save|read|enter|input|"
    r"write|append|move|go|repeat|continue|check|verify|collect|process|send|"
    r"assign|prompt|ask|take|open|close|start|begin|call|run|execute|wait|"
    r"validate|create|generate|return|fetch|load|delete|remove)\b",
    re.I,
)


def _question(condition):
    text = titleize(strip_system_subject(condition)).strip(" .,;:")
    if not text:
        return ""
    return text if QUESTION_RE.search(text) else f"{text}?"


def _clean_step(text):
    text = strip_system_subject(text)
    text = re.sub(r"^(?:then|next|after that|finally|now)\b[,:]?\s*", "", text, flags=re.I)
    return titleize(text.strip(" .,;:"))


def _step_type(text):
    if DOCUMENT_RE.match(text):
        return "document"
    if INPUT_RE.match(text) or OUTPUT_RE.match(text):
        return "io"
    return "process"


def split_actions(text):
    """Split a loop body into steps only when every piece is its own action."""
    parts = [
        part.strip(" .")
        for part in re.split(r";\s*|\s+and\s+|,\s*", text)
        if part.strip(" .")
    ]
    if len(parts) > 1 and all(ACTION_VERB_RE.match(part) for part in parts):
        return parts
    return [text.strip(" .")]


class FlowBuilder:
    def __init__(self):
        self.nodes = []
        self.edges = []
        self.used = set()
        self.current = None
        self.frames = []
        # (source_id, edge_label, frame, branch) for the next step
        self.pending = None
        self.warnings = []
        self.back_edges = []
        self.steps = 0
        self.decisions = 0
        self.loops = 0
        self.explicit_start = False
        self.explicit_end = False

    # -- primitives ---------------------------------------------------------
    def _node(self, node_type, label):
        node = make_node(unique(f"n_{slug(label)}", self.used), node_type, label)
        self.nodes.append(node)
        return node

    def _connect(self, source, target, label="", **extra):
        if not source or not target or source == target:
            return None
        edge = make_edge(
            unique(f"e_{slug(source)}_{slug(target)}", self.used),
            source,
            target,
            label,
            **extra,
        )
        self.edges.append(edge)
        return edge

    # -- steps --------------------------------------------------------------
    def start(self, label="Start"):
        node = self._node("terminator", label)
        if self.current:
            self._connect(self.current, node["id"])
        self.current = node["id"]
        self.pending = None
        self.explicit_start = True
        return node

    def end(self, label="End"):
        node = self._node("terminator", label)
        tails = []
        for frame in self.frames:
            for branch in ("yes", "no"):
                tail = frame["tails"].get(branch)
                if tail:
                    tails.append((tail, frame["labels"][branch]))
                else:
                    self.warnings.append(
                        f"Decision “{frame['label']}” has no "
                        f"{'Yes' if branch == 'yes' else 'No'} branch; only what you "
                        "described was drawn."
                    )
        if self.current:
            tail_label = ""
            if self.pending and self.pending[0] == self.current:
                tail_label = self.pending[1]
            tails.append((self.current, tail_label))
        seen = set()
        for tail, label in tails:
            if tail in seen:
                continue
            seen.add(tail)
            self._connect(tail, node["id"], label)
        self.current = node["id"]
        self.frames = []
        self.pending = None
        self.explicit_end = True
        return node

    def step(self, label, node_type="process"):
        label = _clean_step(label) if node_type in ("process", "document") else titleize(label)
        if not label:
            return None
        node = self._node(node_type, label)
        if self.pending:
            source, edge_label, frame, branch = self.pending
            self._connect(source, node["id"], edge_label)
            if frame is not None:
                frame["tails"][branch] = node["id"]
            self.pending = None
        else:
            self._connect(self.current, node["id"])
        self.current = node["id"]
        self.steps += 1
        return node

    def decision(self, condition):
        label = _question(condition)
        if not label:
            return None
        node = self._node("decision", label)
        self._connect(self.current, node["id"])
        self.frames.append(
            {"id": node["id"], "label": label, "tails": {}, "labels": {"yes": "Yes", "no": "No"}}
        )
        self.current = node["id"]
        self.pending = None
        self.decisions += 1
        return node

    def branch(self, branch):
        if not self.frames:
            return False
        frame = self.frames[-1]
        self.pending = (frame["id"], frame["labels"][branch], frame, branch)
        self.current = frame["id"]
        return True

    def loop(self, kind, condition, body):
        label = _question(condition)
        if not label:
            return
        node = self._node("decision", label)
        self._connect(self.current, node["id"])
        self.current = node["id"]
        self.loops += 1
        steps = split_actions(body) if body else []
        if not steps:
            self.warnings.append(
                f"The loop “{label}” does not say what to repeat, so no loop body was drawn."
            )
            self.warnings.append(
                f"Decision “{label}” has no No branch; only what you described was drawn."
            )
            return
        body_label = "No" if kind.lower() == "repeat until" else "Yes"
        for index, piece in enumerate(steps):
            text = _clean_step(piece)
            nxt = self._node(_step_type(text), text)
            self._connect(self.current, nxt["id"], body_label if index == 0 else "")
            self.current = nxt["id"]
            self.steps += 1
        back = self._connect(
            self.current,
            node["id"],
            "No" if kind.lower() == "repeat until" else "Yes",
            routing="elbow",
            lineStyle="dashed",
        )
        if back:
            self.back_edges.append(back["id"])
        self.current = node["id"]
        # The exit branch leaves the decision once the loop is over.
        self.pending = (
            node["id"],
            "Yes" if kind.lower() == "repeat until" else "No",
            None,
            None,
        )


def _handle(builder, clause):
    raw = clause.strip()
    if not raw:
        return
    if START_RE.match(raw):
        builder.start("Start")
        return
    if END_RE.match(raw):
        builder.end("End")
        return

    # A branch of the decision that is still open.
    if builder.frames:
        match = ELSE_RE.match(raw)
        if match:
            builder.branch("no")
            if match.group("rest"):
                rest = _clean_step(match.group("rest"))
                builder.step(rest, _step_type(rest))
            return
        match = BRANCH_YES_RE.match(raw)
        if match:
            builder.branch("yes")
            if match.group("rest"):
                rest = _clean_step(match.group("rest"))
                builder.step(rest, _step_type(rest))
            return
        match = BRANCH_NO_RE.match(raw)
        if match:
            builder.branch("no")
            if match.group("rest"):
                rest = _clean_step(match.group("rest"))
                builder.step(rest, _step_type(rest))
            return

    loop = LOOP_RE.match(raw)
    if loop:
        builder.loop(loop.group("kind"), loop.group("cond"), loop.group("body"))
        return

    stripped = strip_system_subject(raw)
    check = CHECK_RE.match(stripped)
    if check:
        builder.decision(check.group("cond"))
        return

    if_action = IF_ACTION_RE.match(raw)
    if if_action:
        builder.decision(if_action.group("cond"))
        builder.branch("yes")
        action = _clean_step(if_action.group("action"))
        builder.step(action, _step_type(action))
        return

    if QUESTION_RE.search(raw) or CONDITION_START_RE.match(raw):
        builder.decision(raw)
        return

    step = _clean_step(raw)
    if step:
        builder.step(step, _step_type(step))


def _connect_implicit_ends(builder):
    """Add the standard terminators a description left implicit, and say so."""
    if builder.nodes and not builder.explicit_start:
        start = make_node(unique("n_start", builder.used), "terminator", "Start")
        builder.nodes.insert(0, start)
        starts = {edge["target"] for edge in builder.edges}
        first = next((node for node in builder.nodes[1:] if node["id"] not in starts), None)
        if first:
            builder._connect(start["id"], first["id"])
        builder.warnings.append(
            "No start step was described, so a standard Start terminator was added."
        )

    if builder.nodes and not builder.explicit_end:
        outgoing = {edge["source"] for edge in builder.edges}
        end = make_node(unique("n_end", builder.used), "terminator", "End")
        builder.nodes.append(end)
        leaves = [
            node["id"]
            for node in builder.nodes
            if node["id"] not in outgoing and node["id"] != end["id"]
        ]
        for leaf in leaves:
            builder._connect(leaf, end["id"])
        if leaves:
            builder.warnings.append(
                "No end step was described, so a standard End terminator was added."
            )


def _structure_warnings(builder):
    outgoing = {}
    incoming = {}
    for edge in builder.edges:
        outgoing.setdefault(edge["source"], []).append(edge)
        incoming.setdefault(edge["target"], []).append(edge)
    for node in builder.nodes:
        if node["type"] == "decision":
            branches = [
                edge
                for edge in outgoing.get(node["id"], [])
                if edge["id"] not in builder.back_edges
            ]
            if len(branches) < 2:
                builder.warnings.append(
                    f"Decision “{node['label']}” has {len(branches)} outgoing "
                    f"branch{'es' if len(branches) != 1 else ''}; a decision usually "
                    "has two."
                )
        if node["type"] != "terminator" and not incoming.get(node["id"]):
            builder.warnings.append(
                f"“{node['label']}” is not connected to the start of the flow."
            )


def generate_flowchart_diagram(text):
    builder = FlowBuilder()
    for clause in clauses(text):
        _handle(builder, clause)

    if not builder.nodes:
        return finalize(
            "flowchart",
            [],
            [],
            name="Generated flowchart",
            summary="",
            warnings=["No steps could be read from the description."],
            stats={},
        )

    _connect_implicit_ends(builder)
    _structure_warnings(builder)
    layered_rel(builder.nodes, builder.edges, set(builder.back_edges))

    decisions = sum(1 for node in builder.nodes if node["type"] == "decision")
    details = [
        f"{builder.steps} step{'' if builder.steps == 1 else 's'}",
        f"{decisions} decision{'' if decisions == 1 else 's'}",
    ]
    if builder.loops:
        details.append(f"{builder.loops} loop{'' if builder.loops == 1 else 's'}")

    return finalize(
        "flowchart",
        builder.nodes,
        builder.edges,
        name="Generated flowchart",
        summary=(
            f"Generated {len(builder.nodes)} shapes and {len(builder.edges)} "
            f"connectors from the description."
        ),
        warnings=builder.warnings,
        stats={
            "steps": builder.steps,
            "decisions": decisions,
            "loops": builder.loops,
            "details": details,
        },
    )
