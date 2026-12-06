from diagram.text_to_dfd import generate_dfd_diagram


def _nodes(diagram, node_type):
    return [node for node in diagram["nodes"] if node["type"] == node_type]


def _flow(diagram, source_label, target_label):
    nodes = {node["id"]: node["label"] for node in diagram["nodes"]}
    return next(
        edge
        for edge in diagram["edges"]
        if nodes.get(edge["source"]) == source_label and nodes.get(edge["target"]) == target_label
    )


def test_external_entity_sends_data_to_a_process():
    result = generate_dfd_diagram("A customer submits login details to the login system.")
    assert result["ok"]
    diagram = result["diagram"]
    assert diagram["diagram_type"] == "dfd"
    assert [node["label"] for node in _nodes(diagram, "externalEntity")] == ["Customer"]
    assert [node["label"] for node in _nodes(diagram, "dfdProcess")] == ["Login System"]
    flow = _flow(diagram, "Customer", "Login System")
    assert flow["label"] == "Login details"
    assert _nodes(diagram, "dataStore") == []
    assert result["warnings"] == []


def test_a_process_alone_is_created_without_inventing_flows():
    result = generate_dfd_diagram("The system validates the registration details.")
    assert result["ok"]
    diagram = result["diagram"]
    assert [node["label"] for node in _nodes(diagram, "dfdProcess")] == [
        "Validate Registration Details"
    ]
    assert diagram["edges"] == []
    assert any("not connected" in warning for warning in result["warnings"])


def test_storage_creates_a_process_a_store_and_its_flow():
    result = generate_dfd_diagram(
        "The system stores student information in the student database."
    )
    assert result["ok"]
    diagram = result["diagram"]
    assert [node["label"] for node in _nodes(diagram, "dataStore")] == ["Student Database"]
    process = _nodes(diagram, "dfdProcess")[0]
    store = _nodes(diagram, "dataStore")[0]
    flow = next(edge for edge in diagram["edges"] if edge["target"] == store["id"])
    assert flow["source"] == process["id"]
    assert flow["label"].lower() == "student information"


def test_no_data_store_without_storage_wording():
    result = generate_dfd_diagram(
        "A customer submits an order to the order system. "
        "The system sends confirmation to the customer."
    )
    assert result["ok"]
    assert _nodes(result["diagram"], "dataStore") == []


def test_the_registration_example_keeps_flow_direction_and_labels():
    result = generate_dfd_diagram(
        "A student submits registration details to the registration system. "
        "The system validates the details and stores student information in the student database. "
        "The system sends confirmation to the student."
    )
    assert result["ok"]
    diagram = result["diagram"]
    assert [node["label"] for node in _nodes(diagram, "externalEntity")] == ["Student"]
    processes = {node["label"] for node in _nodes(diagram, "dfdProcess")}
    assert processes == {"Registration System", "Validate Details", "Store Student Information"}
    assert [node["label"] for node in _nodes(diagram, "dataStore")] == ["Student Database"]

    assert _flow(diagram, "Student", "Registration System")["label"] == "Registration details"
    assert _flow(diagram, "Registration System", "Validate Details")["label"] == "Details"
    assert (
        _flow(diagram, "Validate Details", "Store Student Information")["label"]
        == "Student information"
    )
    assert _flow(diagram, "Store Student Information", "Student Database")["label"] == "Student information"


def test_every_flow_references_existing_nodes_and_no_store_to_store_flow():
    result = generate_dfd_diagram(
        "A customer submits an order to the order system. "
        "The system stores the order in the order database. "
        "The system sends a receipt to the customer."
    )
    assert result["ok"]
    diagram = result["diagram"]
    by_id = {node["id"]: node for node in diagram["nodes"]}
    for edge in diagram["edges"]:
        assert edge["source"] in by_id and edge["target"] in by_id
        assert not (
            by_id[edge["source"]]["type"] == "dataStore"
            and by_id[edge["target"]]["type"] == "dataStore"
        )


def test_unreadable_clause_is_reported():
    result = generate_dfd_diagram("Something wonderful will happen eventually.")
    assert not result["ok"]
    assert result["diagram"] is None
    assert any("nothing was generated" in warning for warning in result["warnings"])
