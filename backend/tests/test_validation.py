from diagram.validation import apply_fixes, validate_diagram_report

from diagram.schema import default_style


def _node(node_id, node_type="entity", label=None, position=None):
    return {
        "id": node_id,
        "type": node_type,
        "label": label or node_id,
        "position": position or {"x": 0, "y": 0},
        "size": {"width": 120, "height": 50},
        "style": default_style(),
        "attributes": [],
        "methods": [],
    }


def _edge(edge_id, source, target, label=""):
    return {
        "id": edge_id,
        "source": source,
        "target": target,
        "label": label,
        "style": default_style(),
    }


def _diagram(nodes, edges, diagram_type="er"):
    return {"version": 1, "diagram_type": diagram_type, "nodes": nodes, "edges": edges, "groups": []}


def test_reports_duplicate_ids_and_dangling_edges():
    data = _diagram(
        [_node("a"), _node("a"), _node("b", position={"x": "left", "y": 20})],
        [_edge("e1", "a", "missing"), _edge("e1", "a", "b")],
    )
    report = validate_diagram_report(data)
    assert not report["ok"]
    codes = {issue["code"] for issue in report["errors"]}
    assert {"duplicate_node_id", "invalid_position", "edge_missing_nodes", "duplicate_edge_id"} <= codes

    safe_ids = {fix["id"] for fix in report["fixes"] if fix["safe"]}
    assert "rename_duplicate_node_ids" in safe_ids
    assert "place_missing_positions" in safe_ids
    assert "remove_dangling_edges" in {fix["id"] for fix in report["fixes"] if not fix["safe"]}


def test_safe_fixes_repair_structure_and_keep_content():
    unplaced = _node("a")
    unplaced.pop("position")
    data = _diagram(
        [_node("a"), unplaced, _node("b")],
        [_edge("e1", "a", "missing"), _edge("e2", "a", "b")],
    )
    corrected, applied = apply_fixes(data, "safe")
    assert "rename_duplicate_node_ids" in applied
    assert "place_missing_positions" in applied
    # A dangling connector changes meaning, so safe mode leaves it alone.
    assert len(corrected["edges"]) == 2
    report = validate_diagram_report(corrected)
    assert not any(issue["code"] == "duplicate_node_id" for issue in report["errors"])
    assert any(issue["code"] == "edge_missing_nodes" for issue in report["errors"])


def test_confirmed_mode_removes_dangling_edges():
    data = _diagram(
        [_node("a"), _node("b")],
        [_edge("e1", "a", "missing"), _edge("e2", "a", "b")],
    )
    corrected, applied = apply_fixes(data, "confirmed")
    assert applied[-1] == "remove_dangling_edges"
    assert len(corrected["edges"]) == 1
    assert validate_diagram_report(corrected)["ok"]


def test_missing_ids_and_invalid_types_are_fixed_without_guessing():
    data = _diagram(
        [
            {"type": "not-a-shape", "label": "Loose", "position": {"x": 10, "y": 10}},
            _node("b"),
        ],
        [{"source": "b", "target": "b"}],
    )
    corrected, applied = apply_fixes(data, "safe")
    assert "assign_missing_node_ids" in applied
    assert "coerce_invalid_types" in applied
    assert "assign_missing_edge_ids" in applied
    assert corrected["nodes"][0]["type"] == "entity"
    assert corrected["nodes"][0]["id"]
    assert corrected["edges"][0]["id"]


def test_structural_warnings_and_suggestions():
    data = _diagram([_node("a", "entity"), _node("b", "entity")], [])
    report = validate_diagram_report(data)
    codes = {issue["code"] for issue in report["warnings"]}
    assert "isolated_entity" in codes
    assert "missing_attributes" in codes
    suggestion_codes = {issue["code"] for issue in report["suggestions"]}
    assert "connect_entity" in suggestion_codes

    relationship_only = _diagram(
        [_node("a", "entity"), _node("r", "relationship", "has"), _node("b", "entity")],
        [_edge("e1", "a", "r"), _edge("e2", "b", "r")],
        diagram_type="er",
    )
    assert all(
        issue["code"] != "relationship_under_connected"
        for issue in validate_diagram_report(relationship_only)["warnings"]
    )

    lonely_relationship = _diagram(
        [_node("a", "entity"), _node("r", "relationship", "has")],
        [_edge("e1", "a", "r")],
    )
    assert any(
        issue["code"] == "relationship_under_connected"
        for issue in validate_diagram_report(lonely_relationship)["warnings"]
    )


def test_route_validates_and_applies_safe_fixes(client):
    data = _diagram([_node("a"), _node("a")], [])
    response = client.post("/api/validate", json={"diagram": data, "apply": "safe"})
    assert response.status_code == 200
    body = response.get_json()
    assert body["corrected"] is not None
    assert "rename_duplicate_node_ids" in body["applied"]
    assert not any(issue["code"] == "duplicate_node_id" for issue in body["errors"])

    bad = client.post("/api/validate", json={"diagram": "no"})
    assert bad.status_code == 400
