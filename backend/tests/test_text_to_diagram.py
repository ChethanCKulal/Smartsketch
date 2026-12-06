from diagram.text_to_diagram import generate_er_diagram


def _labels(nodes, node_type):
    return sorted(node["label"] for node in nodes if node["type"] == node_type)


def _overlaps(nodes):
    pairs = 0
    for i, first in enumerate(nodes):
        for second in nodes[i + 1:]:
            a, b = first, second
            if not (
                a["position"]["x"] + a["size"]["width"] <= b["position"]["x"]
                or b["position"]["x"] + b["size"]["width"] <= a["position"]["x"]
                or a["position"]["y"] + a["size"]["height"] <= b["position"]["y"]
                or b["position"]["y"] + b["size"]["height"] <= a["position"]["y"]
            ):
                pairs += 1
    return pairs


def test_two_entities_and_a_relationship():
    result = generate_er_diagram(
        "Customer has attributes: CustomerID, Name, Email. Customer places many Orders."
    )
    assert result["ok"]
    diagram = result["diagram"]
    assert diagram["diagram_type"] == "er"
    # Entity names are singularised, so "Orders" becomes "Order".
    assert _labels(diagram["nodes"], "entity") == ["Customer", "Order"]
    assert _labels(diagram["nodes"], "attribute") == ["CustomerID", "Email", "Name"]
    assert _labels(diagram["nodes"], "relationship") == ["places"]

    relationship = next(n for n in diagram["nodes"] if n["type"] == "relationship")
    incoming = [e for e in diagram["edges"] if e["target"] == relationship["id"]]
    assert len(incoming) == 2
    assert sorted(edge["label"] for edge in incoming) == ["1", "N"]
    assert len({node["id"] for node in diagram["nodes"]}) == len(diagram["nodes"])
    assert len({edge["id"] for edge in diagram["edges"]}) == len(diagram["edges"])
    assert _overlaps(diagram["nodes"]) == 0


def test_attributes_for_several_entities():
    result = generate_er_diagram(
        "Student has attributes: StudentID, Name, Email. "
        "Course has attributes: CourseCode, Title. "
        "Student enrolls in many Courses."
    )
    assert result["ok"]
    diagram = result["diagram"]
    attributes = _labels(diagram["nodes"], "attribute")
    assert attributes == ["CourseCode", "Email", "Name", "StudentID", "Title"]
    assert _labels(diagram["nodes"], "relationship") == ["enrolls in"]


def test_no_entities_is_reported_not_invented():
    result = generate_er_diagram("Maybe draw a nice picture of a workspace.")
    assert not result["ok"]
    assert "No entities" in result["error"]
    assert result["diagram"] is None
    assert result["warnings"]


def test_ambiguous_relationship_is_not_invented():
    result = generate_er_diagram("There is a link between the two systems.")
    assert not result["ok"]
    assert any("nothing was generated" in warning.lower() for warning in result["warnings"])


def test_unreadable_clause_is_reported_while_readable_ones_are_kept():
    result = generate_er_diagram(
        "Customer has attributes: Name. Something pleasant happens next."
    )
    assert result["ok"]
    assert any("Something pleasant happens next" in warning for warning in result["warnings"])


def test_explicit_cardinality_without_a_name_leaves_the_diamond_empty():
    result = generate_er_diagram("one-to-many between Customer and Orders")
    assert result["ok"]
    assert _labels(result["diagram"]["nodes"], "relationship") == [""]
    assert any("left unlabelled" in warning for warning in result["warnings"])


DESCRIPTIONS = {
    "er": "Customer has attributes: Name. Customer owns many Orders.",
    "flowchart": "Start. Enter a number. Display the result. End.",
    "uml": "Create a Student class with name attributes.",
    "dfd": "A customer submits login details to the login system.",
}


def test_route_generates_every_supported_type(client):
    for diagram_type, description in DESCRIPTIONS.items():
        response = client.post(
            "/api/generate-diagram",
            json={"description": description, "diagram_type": diagram_type},
        )
        assert response.status_code == 200, (diagram_type, response.get_json())
        body = response.get_json()
        assert body["ok"] is True
        assert body["diagram"]["diagram_type"] == diagram_type
        assert body["diagram"]["nodes"]
        assert body["stats"]["nodes"] == len(body["diagram"]["nodes"])
        assert body["stats"]["details"]


def test_route_rejects_an_unsupported_type(client):
    unsupported = client.post(
        "/api/generate-diagram",
        json={"description": "Plan the release.", "diagram_type": "gantt"},
    )
    assert unsupported.status_code == 422
    assert unsupported.get_json()["supported"] == ["dfd", "er", "flowchart", "uml"]


def test_route_rejects_an_empty_description(client):
    empty = client.post("/api/generate-diagram", json={"description": "   "})
    assert empty.status_code == 400
