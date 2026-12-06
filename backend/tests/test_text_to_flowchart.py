from diagram.text_to_flowchart import generate_flowchart_diagram


def _labels(diagram, node_type):
    return [node["label"] for node in diagram["nodes"] if node["type"] == node_type]


def _by_label(diagram, label):
    return next(node for node in diagram["nodes"] if node["label"] == label)


def _outgoing(diagram, node):
    return [edge for edge in diagram["edges"] if edge["source"] == node["id"]]


def _overlaps(nodes):
    pairs = 0
    for i, first in enumerate(nodes):
        for second in nodes[i + 1:]:
            a, b = first["position"], second["position"]
            if not (
                a["x"] + first["size"]["width"] <= b["x"]
                or b["x"] + second["size"]["width"] <= a["x"]
                or a["y"] + first["size"]["height"] <= b["y"]
                or b["y"] + second["size"]["height"] <= a["y"]
            ):
                pairs += 1
    return pairs


def test_sequential_steps_become_a_connected_chain():
    result = generate_flowchart_diagram(
        "Start. Enter two numbers. Add the numbers. Display the result. End."
    )
    assert result["ok"]
    diagram = result["diagram"]
    assert diagram["diagram_type"] == "flowchart"
    assert _labels(diagram, "terminator") == ["Start", "End"]
    assert _labels(diagram, "io") == ["Enter two numbers", "Display the result"]
    assert _labels(diagram, "process") == ["Add the numbers"]

    chain = ["Start", "Enter two numbers", "Add the numbers", "Display the result", "End"]
    for source, target in zip(chain, chain[1:]):
        source_node = _by_label(diagram, source)
        targets = {edge["target"] for edge in _outgoing(diagram, source_node)}
        assert _by_label(diagram, target)["id"] in targets

    assert len({node["id"] for node in diagram["nodes"]}) == len(diagram["nodes"])
    assert all(edge["source"] != edge["target"] for edge in diagram["edges"])
    assert _overlaps(diagram["nodes"]) == 0
    assert result["warnings"] == []


def test_decision_branches_keep_their_labels():
    result = generate_flowchart_diagram(
        "Start. Enter a number. Check whether the number is even. "
        "If yes, display Even. Otherwise, display Odd. End."
    )
    assert result["ok"]
    diagram = result["diagram"]
    decision = _by_label(diagram, "The number is even?")
    assert decision["type"] == "decision"

    branches = {edge["label"]: edge["target"] for edge in _outgoing(diagram, decision)}
    assert set(branches) == {"Yes", "No"}
    assert branches["Yes"] == _by_label(diagram, "Display Even")["id"]
    assert branches["No"] == _by_label(diagram, "Display Odd")["id"]

    end = _by_label(diagram, "End")
    incoming = {edge["source"] for edge in diagram["edges"] if edge["target"] == end["id"]}
    assert _by_label(diagram, "Display Even")["id"] in incoming
    assert _by_label(diagram, "Display Odd")["id"] in incoming


def test_single_sentence_if_else_creates_one_decision():
    result = generate_flowchart_diagram(
        "Start. Enter the total. If the total is above 100, apply a discount. "
        "Otherwise, charge the full price. End."
    )
    assert result["ok"]
    diagram = result["diagram"]
    assert _labels(diagram, "decision") == ["The total is above 100?"]
    decision = _by_label(diagram, "The total is above 100?")
    labels = {edge["label"] for edge in _outgoing(diagram, decision)}
    assert labels == {"Yes", "No"}


def test_loop_has_a_backward_edge_and_a_labelled_exit():
    result = generate_flowchart_diagram(
        "Start. Initialize counter to 1. "
        "While counter is less than 5, display counter and increment counter. End."
    )
    assert result["ok"]
    diagram = result["diagram"]
    decision = _by_label(diagram, "Counter is less than 5?")
    assert decision["type"] == "decision"

    back = [
        edge
        for edge in diagram["edges"]
        if edge["target"] == decision["id"] and edge["source"] != _by_label(diagram, "Initialize counter to 1")["id"]
    ]
    assert len(back) == 1
    assert back[0]["source"] == _by_label(diagram, "Increment counter")["id"]
    assert back[0]["label"] == "Yes"

    exit_edge = next(
        edge for edge in diagram["edges"]
        if edge["source"] == decision["id"] and edge["target"] == _by_label(diagram, "End")["id"]
    )
    assert exit_edge["label"] == "No"


def test_implicit_start_and_end_are_added_and_reported():
    result = generate_flowchart_diagram(
        "A student enters their username and password. "
        "The system checks whether the credentials are valid. "
        "If valid, the dashboard is displayed. Otherwise, an error message is displayed."
    )
    assert result["ok"]
    diagram = result["diagram"]
    assert _labels(diagram, "terminator") == ["Start", "End"]
    assert any("Start terminator was added" in warning for warning in result["warnings"])
    assert any("End terminator was added" in warning for warning in result["warnings"])
    assert _labels(diagram, "decision") == ["The credentials are valid?"]


def test_a_description_without_actions_is_reported():
    result = generate_flowchart_diagram("   ")
    assert not result["ok"]
    assert result["diagram"] is None


def test_every_edge_references_existing_nodes():
    result = generate_flowchart_diagram(
        "Start. Read the file. If the file is empty, display a warning. "
        "Otherwise, print the first line. End."
    )
    assert result["ok"]
    diagram = result["diagram"]
    ids = {node["id"] for node in diagram["nodes"]}
    for edge in diagram["edges"]:
        assert edge["source"] in ids and edge["target"] in ids
        assert edge["source"] != edge["target"]
