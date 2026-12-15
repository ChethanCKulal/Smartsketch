from diagram.text_to_dfd import generate_dfd_diagram
from diagram.schema import FAMILY_NODE_TYPES
from diagram.validation import validate_diagram_report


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
    assert processes == {"Registration System", "Validate Details", "Store Student Information", "Send Confirmation"}
    assert [node["label"] for node in _nodes(diagram, "dataStore")] == ["Student Database"]

    assert _flow(diagram, "Student", "Registration System")["label"] == "Registration details"
    assert _flow(diagram, "Registration System", "Validate Details")["label"] == "Details"
    assert (
        _flow(diagram, "Validate Details", "Store Student Information")["label"]
        == "Student information"
    )
    assert _flow(diagram, "Store Student Information", "Student Database")["label"] == "Student information"
    assert _flow(diagram, "Store Student Information", "Send Confirmation")["label"] == "Confirmation"
    assert _flow(diagram, "Send Confirmation", "Student")["label"] == "Confirmation"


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


def test_process_to_external_response_and_passive_voice():
    result = generate_dfd_diagram(
        "The system sends a login result to the customer. Login details are submitted by the customer to the system."
    )
    assert result["ok"]
    diagram = result["diagram"]
    assert _flow(diagram, "Customer", "System")["label"] == "Login details"
    response = next(node for node in _nodes(diagram, "dfdProcess") if node["label"] == "Send Login Result")
    assert _flow(diagram, "Send Login Result", "Customer")["label"] == "Login result"


def test_store_read_and_update_are_distinct_from_processes():
    result = generate_dfd_diagram(
        "The system retrieves account details from the database. The system updates the order database."
    )
    assert result["ok"]
    labels = {node["label"] for node in result["diagram"]["nodes"]}
    assert {"Retrieve Account Details", "Update Order", "Database", "Order Database"} <= labels
    process = next(node for node in result["diagram"]["nodes"] if node["label"] == "Retrieve Account Details")
    assert _flow(result["diagram"], "Database", process["label"])["label"] == "Account details"


def test_multiple_actions_create_meaningful_processes_and_stores():
    result = generate_dfd_diagram(
        "A customer submits an order to the order system. The system validates the order details, "
        "checks product availability in the inventory database, calculates the total amount, "
        "stores the order in the order database, and sends an order confirmation to the customer."
    )
    assert result["ok"]
    diagram = result["diagram"]
    labels = {node["label"] for node in diagram["nodes"]}
    assert {"Customer", "Order System", "Inventory Database", "Order Database"} <= labels
    assert any(label.startswith("Validate") for label in labels)
    assert any(label.startswith("Check") for label in labels)
    assert any(label.startswith("Calculate") for label in labels)
    assert any(label.startswith("Store") for label in labels)
    assert any(label.startswith("Send") for label in labels)
    assert len([node for node in diagram["nodes"] if node["type"] == "dfdProcess"]) >= 5
    assert all(edge["source"] != edge["target"] and edge["label"].strip() for edge in diagram["edges"])


def test_duplicate_processes_and_identical_flows_are_suppressed_but_labels_are_preserved():
    result = generate_dfd_diagram(
        "A customer submits login details to the login system. The system validates login details. "
        "The system validates login details. The system sends login result to the customer. "
        "The system sends confirmation to the customer."
    )
    assert result["ok"]
    diagram = result["diagram"]
    assert [node["label"] for node in _nodes(diagram, "dfdProcess")].count("Validate Login Details") == 1
    customer = next(node for node in _nodes(diagram, "externalEntity") if node["label"] == "Customer")
    system = next(node for node in _nodes(diagram, "dfdProcess") if node["label"] == "Login System")
    response_labels = {node["label"] for node in _nodes(diagram, "dfdProcess")}
    assert "Send Login Result" in response_labels and "Send Confirmation" in response_labels
    labels = [edge["label"] for edge in diagram["edges"] if edge["target"] == customer["id"]]
    assert sorted(labels) == ["Confirmation", "Login result"]


def test_ambiguous_actor_sentence_does_not_invent_a_process_flow():
    result = generate_dfd_diagram("Something wonderful will happen eventually.")
    assert not result["ok"]
    assert result["diagram"] is None
    assert any("nothing was generated" in warning for warning in result["warnings"])


def _dfd_node(node_id, node_type, label):
    return {
        "id": node_id,
        "type": node_type,
        "label": label,
        "position": {"x": 0, "y": 0},
        "size": {"width": 120, "height": 60},
    }


def _dfd_edge(edge_id, source, target, label="payload"):
    return {"id": edge_id, "source": source, "target": target, "label": label}


def test_dfd_validation_rejects_direct_external_store_and_store_store_flows():
    data = {
        "diagram_type": "dfd",
        "nodes": [
            _dfd_node("external", "externalEntity", "Customer"),
            _dfd_node("store1", "dataStore", "Orders"),
            _dfd_node("store2", "dataStore", "Archive"),
        ],
        "edges": [_dfd_edge("e1", "external", "store1"), _dfd_edge("e2", "store1", "store2")],
    }
    report = validate_diagram_report(data)
    codes = {issue["code"] for issue in report["errors"]}
    assert "dfd_forbidden_connection" in codes


def test_dfd_validation_reports_unlabeled_self_loop_isolated_and_process_direction_warnings():
    data = {
        "diagram_type": "dfd",
        "nodes": [
            _dfd_node("process", "dfdProcess", "Validate Order"),
            _dfd_node("orphan", "dfdProcess", "Orphan Process"),
            _dfd_node("isolated", "externalEntity", "Customer"),
        ],
        "edges": [_dfd_edge("loop", "process", "process", "")],
    }
    report = validate_diagram_report(data)
    codes = {issue["code"] for issue in report["warnings"]}
    assert {"dfd_unlabeled_flow", "dfd_self_loop", "dfd_isolated_component", "dfd_process_no_input", "dfd_process_no_output"} <= codes


def test_dfd_validation_rejects_non_participant_flow_endpoints():
    data = {
        "diagram_type": "dfd",
        "nodes": [
            _dfd_node("process", "dfdProcess", "Validate Order"),
            _dfd_node("flow-node", "dataFlow", "Order Details"),
        ],
        "edges": [_dfd_edge("e1", "process", "flow-node")],
    }
    report = validate_diagram_report(data)
    assert any(issue["code"] == "dfd_invalid_flow_endpoint" for issue in report["errors"])


def test_generated_dfd_has_canonical_structure_and_family_types():
    result = generate_dfd_diagram("A customer submits login details to the login system.")
    assert result["ok"]
    diagram = result["diagram"]
    assert set(("version", "diagram_type", "nodes", "edges", "groups", "meta")) <= diagram.keys()
    assert diagram["diagram_type"] == "dfd"
    assert {node["type"] for node in diagram["nodes"]} <= FAMILY_NODE_TYPES["dfd"]
    node_ids = {node["id"] for node in diagram["nodes"]}
    assert all(edge["source"] in node_ids and edge["target"] in node_ids for edge in diagram["edges"])
