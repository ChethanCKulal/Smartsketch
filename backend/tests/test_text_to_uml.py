from diagram.text_to_uml import generate_uml_diagram


def _class(diagram, label):
    return next(
        node for node in diagram["nodes"]
        if node["type"] == "class" and node["label"] == label
    )


def _edges_of(diagram, kind):
    return [edge for edge in diagram["edges"] if edge.get("relationshipType") == kind]


def test_one_class_with_attributes_and_methods():
    result = generate_uml_diagram(
        "Create a Student class with studentId, name and email attributes. "
        "Include registerCourse and viewDetails methods."
    )
    assert result["ok"]
    diagram = result["diagram"]
    assert diagram["diagram_type"] == "uml"
    student = _class(diagram, "Student")
    assert student["attributes"] == ["studentId", "name", "email"]
    assert student["methods"] == ["registerCourse()", "viewDetails()"]
    assert result["warnings"] == []


def test_methods_are_not_stored_as_attributes():
    result = generate_uml_diagram(
        "Create an Account class with balance and owner attributes and deposit methods."
    )
    assert result["ok"]
    account = _class(result["diagram"], "Account")
    assert account["attributes"] == ["balance", "owner"]
    assert account["methods"] == ["deposit()"]


def test_two_classes_keep_their_own_members():
    result = generate_uml_diagram(
        "Create Student and Course classes. Student has studentId and name attributes. "
        "Course has courseId and title attributes."
    )
    assert result["ok"]
    diagram = result["diagram"]
    assert _class(diagram, "Student")["attributes"] == ["studentId", "name"]
    assert _class(diagram, "Course")["attributes"] == ["courseId", "title"]
    assert len([node for node in diagram["nodes"] if node["type"] == "class"]) == 2


def test_inheritance_points_at_the_parent():
    result = generate_uml_diagram(
        "Student and Teacher inherit from Person. Person has name and email attributes. "
        "Student has studentId. Teacher has teacherId."
    )
    assert result["ok"]
    diagram = result["diagram"]
    person = _class(diagram, "Person")
    student = _class(diagram, "Student")
    teacher = _class(diagram, "Teacher")
    assert person["attributes"] == ["name", "email"]
    assert student["attributes"] == ["studentId"]
    assert teacher["attributes"] == ["teacherId"]

    inheritances = _edges_of(diagram, "inheritance")
    assert len(inheritances) == 2
    for edge in inheritances:
        assert edge["target"] == person["id"]
        assert edge["endMarker"] == "hollowTriangle"
    assert {edge["source"] for edge in inheritances} == {student["id"], teacher["id"]}


def test_association_multiplicity_comes_from_the_sentence():
    result = generate_uml_diagram("A Student can enroll in many Courses.")
    assert result["ok"]
    diagram = result["diagram"]
    assert _class(diagram, "Student")["label"] == "Student"
    assert _class(diagram, "Course")["label"] == "Course"
    edge = _edges_of(diagram, "association")[0]
    assert edge["source"] == _class(diagram, "Student")["id"]
    assert edge["target"] == _class(diagram, "Course")["id"]
    assert edge["sourceMultiplicity"] == "1"
    assert edge["targetMultiplicity"] == "0..*"


def test_no_multiplicity_is_invented_when_none_is_written():
    result = generate_uml_diagram("A Teacher teaches Students.")
    assert result["ok"]
    edge = _edges_of(result["diagram"], "association")[0]
    assert edge["sourceMultiplicity"] == "1"
    # "Students" states no multiplicity, so none is invented for that end.
    assert edge["targetMultiplicity"] == ""


def test_aggregation_and_composition_are_distinguished():
    aggregation = generate_uml_diagram("A Department contains multiple Employees.")
    assert aggregation["ok"]
    edge = _edges_of(aggregation["diagram"], "aggregation")[0]
    assert edge["startMarker"] == "hollowDiamond"
    assert edge["target"] == _class(aggregation["diagram"], "Employee")["id"]

    composition = generate_uml_diagram("An Order is composed of OrderItems.")
    assert composition["ok"]
    edge = _edges_of(composition["diagram"], "composition")[0]
    assert edge["startMarker"] == "diamond"
    assert edge["source"] == _class(composition["diagram"], "Order")["id"]
    assert edge["target"] == _class(composition["diagram"], "OrderItem")["id"]


def test_duplicate_relationship_is_reported_not_duplicated():
    result = generate_uml_diagram(
        "Student and Course classes. A Student enrolls in Course. "
        "A Student enrolls in Course."
    )
    assert result["ok"]
    assert len(_edges_of(result["diagram"], "association")) == 1
    assert any("already described" in warning for warning in result["warnings"])


def test_unreadable_clause_is_reported_while_readable_ones_are_kept():
    result = generate_uml_diagram(
        "Create a Student class with name attributes. Please make it pretty."
    )
    assert result["ok"]
    assert _class(result["diagram"], "Student")["attributes"] == ["name"]
    assert any("Please make it pretty" in warning for warning in result["warnings"])


def test_a_description_without_classes_is_reported():
    result = generate_uml_diagram("Draw something attractive in the middle.")
    assert not result["ok"]
    assert result["diagram"] is None
    assert result["warnings"]
