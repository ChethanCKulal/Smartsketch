/**
 * PlantUML import and overlap-free placement (node scripts/check-code-import.mjs).
 *
 * Imported declarations carry no coordinates, so the parser must lay them out
 * itself; these checks fail if two shapes ever share space, if a notation is
 * mistranslated, or if a shape created by a command lands on another one.
 */

import assert from "node:assert/strict";
import { looksLikePlantUml, parsePlantUml, PlantUmlError } from "../src/import/plantuml.js";
import { buildErDiagram, looksLikeErSchemaXml, splitCardinality } from "../src/import/erXml.js";
import { measureNode } from "../src/canvas/autosize.js";
import { findFreePosition } from "../src/canvas/placement.js";
import { applyCommand } from "../src/canvas/commands/executor.js";
import { ACTIONS } from "../src/canvas/commands/types.js";
import {
  FAMILY_NODE_TYPES,
  GENERAL_NODE_TYPES,
  emptyDiagram,
} from "../src/schema/canonical.js";

const UML = `@startuml
title School Enrolment
class Student {
  +name: String
  -age: int
  +enrol(c: Course)
}
interface Person
abstract class User
package School
class Course
Student --|> Person
Student *-- Course : enrols
Person <|-- User
@enduml`;

const parsed = parsePlantUml(UML);
assert.equal(parsed.family, "uml");
assert.equal(parsed.diagram.diagram_type, "uml");
assert.equal(parsed.diagram.meta.name, "School Enrolment");
assert.equal(parsed.stats.shapes, 5);
assert.equal(parsed.stats.connectors, 3);
assert.deepEqual(parsed.warnings, []);

const byLabel = (label) => parsed.diagram.nodes.find((node) => node.label === label);
const student = byLabel("Student");
assert.deepEqual(student.attributes, ["+name: String", "-age: int"]);
assert.deepEqual(student.methods, ["+enrol(c: Course)"]);
assert.equal(byLabel("Person").type, "interface");
const user = parsed.diagram.nodes.find((node) => /User/.test(node.label));
assert.ok(user, "the abstract class is imported");
assert.equal(user.type, "abstractClass", "abstract classes have their own UML shape");
assert.equal(user.label, "User", "the stereotype is drawn by the shape, not baked into the label");
assert.equal(byLabel("School").type, "package");

const edge = (source, target) =>
  parsed.diagram.edges.find((item) => item.source === source.id && item.target === target.id);

const inherits = edge(student, byLabel("Person"));
assert.ok(inherits, "Student --|> Person must exist");
assert.equal(inherits.endMarker, "hollowTriangle", "inheritance points at the parent");
assert.equal(inherits.relationshipType, "inheritance");

const composition = edge(student, byLabel("Course"));
assert.ok(composition, "Student *-- Course must exist");
assert.equal(composition.startMarker, "diamond");
assert.equal(composition.label, "enrols");

const reversed = edge(byLabel("Person"), user);
assert.ok(reversed, "Person <|-- User must exist");
assert.equal(reversed.startMarker, "hollowTriangle", "the arrow sits at the parent's end");

// Every imported type must be one the family can actually draw.
for (const node of parsed.diagram.nodes) {
  assert.ok(
    FAMILY_NODE_TYPES.uml.includes(node.type) || GENERAL_NODE_TYPES.includes(node.type),
    `${node.type} is not a UML shape`
  );
}

const ER = `@startuml
entity Student {
  * id : int
}
entity Course {
  * code : string
}
Student ||--o{ Course : enrolls
@enduml`;

const er = parsePlantUml(ER);
assert.equal(er.family, "er");
assert.equal(er.diagram.nodes.length, 3, "two entities and one relationship diamond");
assert.equal(er.diagram.edges.length, 2);
const studentEntity = er.diagram.nodes.find((node) => node.label === "Student");
assert.deepEqual(studentEntity.attributes, ["* id : int"]);
const diamond = er.diagram.nodes.find((node) => node.type === "relationship");
assert.ok(diamond, "the ER relationship shape is used, not a connector");
assert.equal(diamond.label, "enrolls");
const toDiamond = er.diagram.edges.find((item) => item.source === studentEntity.id);
assert.equal(toDiamond.targetMultiplicity, "1");
const fromDiamond = er.diagram.edges.find((item) => item.target !== studentEntity.id && item.source === diamond.id);
assert.equal(fromDiamond.sourceMultiplicity, "0..*", "the crow's foot is kept as a cardinality");
for (const item of er.diagram.edges) {
  assert.equal(item.startMarker, "none");
  assert.equal(item.endMarker, "none", "an ER relationship is a plain line between shapes");
}

// A member named like a keyword is still a member: `state` inside a block does
// not make an entity-relationship source a state diagram.
const ER_WITH_KEYWORD_MEMBERS = `@startuml
entity Address {
  * address_id : INT
  --
  state : VARCHAR
  start : TIMESTAMP
  class : VARCHAR
}
entity Order {
  * order_id : INT
}
Address ||--o{ Order : ships
@enduml`;

const keywordMembers = parsePlantUml(ER_WITH_KEYWORD_MEMBERS);
assert.equal(keywordMembers.family, "er");
assert.equal(keywordMembers.diagram.nodes.length, 3, "two entities and one diamond");
assert.deepEqual(
  keywordMembers.diagram.nodes.find((node) => node.label === "Address").attributes,
  ["* address_id : INT", "state : VARCHAR", "start : TIMESTAMP", "class : VARCHAR"]
);

const FLOW = `@startuml
start
:Validate order;
if (Valid?) then (yes)
  :Charge card;
else (no)
  :Reject order;
endif
stop
@enduml`;

const flow = parsePlantUml(FLOW);
assert.equal(flow.family, "flowchart");
assert.equal(flow.diagram.nodes.length, 6);
const decision = flow.diagram.nodes.find((node) => node.type === "decision");
assert.equal(decision.label, "Valid?");
const labels = flow.diagram.edges
  .map((item) => item.label)
  .filter(Boolean)
  .sort();
assert.deepEqual(labels, ["no", "yes"], "both branches keep their label");
assert.equal(flow.diagram.edges.length, 6, "start, action, decision, two branches, stop");
assert.equal(flow.diagram.nodes.filter((node) => node.type === "terminator").length, 2);

const STATE = `@startuml
[*] --> Idle
Idle --> Running : start
Running --> [*]
@enduml`;

const state = parsePlantUml(STATE);
assert.equal(state.family, "flowchart");
assert.equal(state.diagram.nodes.length, 4);
assert.equal(state.diagram.nodes.filter((node) => node.type === "roundedRectangle").length, 2);
assert.equal(state.diagram.edges.length, 3);

/* ------------------------------------------------------------- refusals --- */

assert.throws(() => parsePlantUml("@startuml\nparticipant A\nA -> B : hi\n@enduml"), PlantUmlError);
assert.throws(() => parsePlantUml("@startmindmap\n* root\n@endmindmap"), PlantUmlError);
assert.throws(() => parsePlantUml("this is not a diagram"), PlantUmlError);
assert.throws(
  () => parsePlantUml("@startuml\nclass A\nentity B\n@enduml"),
  (error) => error instanceof PlantUmlError && /mixes/.test(error.message)
);
assert.equal(looksLikePlantUml(UML), true);
assert.equal(looksLikePlantUml("<mxfile></mxfile>"), false);

/* -------------------------------------------------------------- layout ---- */

function assertNoOverlap(diagram, label) {
  for (let i = 0; i < diagram.nodes.length; i += 1) {
    for (let j = i + 1; j < diagram.nodes.length; j += 1) {
      const a = diagram.nodes[i];
      const b = diagram.nodes[j];
      const overlaps =
        a.position.x < b.position.x + b.size.width &&
        b.position.x < a.position.x + a.size.width &&
        a.position.y < b.position.y + b.size.height &&
        b.position.y < a.position.y + a.size.height;
      assert.equal(overlaps, false, `${label}: ${a.label} overlaps ${b.label}`);
    }
  }
  for (const node of diagram.nodes) {
    assert.ok(node.position.x >= 0 && node.position.y >= 0, `${label}: ${node.label} is off-canvas`);
    assert.ok(node.size.width > 0 && node.size.height > 0, `${label}: ${node.label} has no size`);
  }
}

assertNoOverlap(parsed.diagram, "UML");
assertNoOverlap(er.diagram, "ER");
assertNoOverlap(flow.diagram, "activity");
assertNoOverlap(state.diagram, "state");

/* ------------------------------------------------------ ER schema XML ---- */

// The plain data the browser's XML reader produces for an <erDiagram> file.
const ER_SCHEMA = {
  name: "EcommerceSystem",
  entities: [
    {
      name: "Customer",
      attributes: [
        { name: "customer_id", type: "INT", key: "PK" },
        { name: "full_name", type: "VARCHAR(100)", key: "" },
        { name: "email", type: "VARCHAR(150)", key: "UNIQUE" },
      ],
    },
    { name: "Order", attributes: [{ name: "order_id", type: "INT", key: "PK" }] },
  ],
  relationships: [
    { from: "Customer", to: "Order", label: "places", fromCardinality: "1", toCardinality: "*" },
  ],
};

const schemaBuilt = buildErDiagram(ER_SCHEMA);
assert.equal(schemaBuilt.diagram.diagram_type, "er");
assert.equal(schemaBuilt.diagram.meta.name, "EcommerceSystem");
assert.equal(schemaBuilt.stats.shapes, 7, "2 entities, 4 attributes and 1 relationship diamond");
assert.equal(schemaBuilt.stats.connectors, 6, "4 attribute lines and 2 relationship lines");

const schemaCustomer = schemaBuilt.diagram.nodes.find((node) => node.label === "Customer");
assert.equal(schemaCustomer.type, "entity", "an entity is a rectangle");
const schemaEmail = schemaBuilt.diagram.nodes.find((node) => node.label === "email");
assert.equal(schemaEmail.type, "attribute", "an attribute is an oval on its entity");
assert.deepEqual(schemaEmail.attributes, ["VARCHAR(150)", "UNIQUE"], "type and key sit under the name");
const schemaPlaces = schemaBuilt.diagram.nodes.find((node) => node.label === "places");
assert.equal(schemaPlaces.type, "relationship", "a relationship is a diamond between entities");

const schemaOrder = schemaBuilt.diagram.nodes.find((node) => node.label === "Order");
const schemaToDiamond = schemaBuilt.diagram.edges.find(
  (item) => item.source === schemaCustomer.id && item.target === schemaPlaces.id
);
assert.equal(schemaToDiamond.targetMultiplicity, "1");
const schemaFromDiamond = schemaBuilt.diagram.edges.find(
  (item) => item.source === schemaPlaces.id && item.target === schemaOrder.id
);
assert.equal(schemaFromDiamond.sourceMultiplicity, "*");
for (const item of schemaBuilt.diagram.edges) {
  assert.equal(item.startMarker, "none");
  assert.equal(item.endMarker, "none", "an ER relationship is a plain line between shapes");
  assert.equal(item.arrow, "none");
}
assertNoOverlap(schemaBuilt.diagram, "ER schema");

// Cardinalities, however the schema writes them.
assert.deepEqual(splitCardinality("1:N"), ["1", "*"]);
assert.deepEqual(splitCardinality("one-to-many"), ["1", "*"]);
assert.deepEqual(splitCardinality("N:M"), ["*", "*"]);
assert.deepEqual(splitCardinality("0..1 -> 1..*"), ["0..1", "1..*"]);
assert.deepEqual(splitCardinality(""), ["", ""]);

// Detection must not claim draw.io XML or PlantUML.
const ER_XML = `<erDiagram name="EcommerceSystem"><entities><entity name="Customer"><attributes><attribute name="customer_id" type="INT" key="PK" required="true" /></attributes></entity></entities></erDiagram>`;
assert.equal(looksLikeErSchemaXml(ER_XML), true);
assert.equal(looksLikeErSchemaXml(`<?xml version="1.0"?>\n${ER_XML}`), true);
assert.equal(looksLikeErSchemaXml(UML), false);
assert.equal(looksLikeErSchemaXml("<mxfile><diagram><mxGraphModel/></diagram></mxfile>"), false);
assert.equal(looksLikeErSchemaXml("<erDiagram name=\"x\"></erDiagram>"), false, "entities are required");

/* ------------------------------------------------------- oval sizing ---- */

// The type/key line only adds room: an oval without one is sized exactly as
// before, so use cases, multivalued and derived attributes are untouched.
for (const type of ["attribute", "usecase", "multivaluedAttribute", "derivedAttribute"]) {
  assert.deepEqual(
    measureNode({ type, label: "Enrol", style: {} }),
    measureNode({ type, label: "Enrol", style: {}, attributes: [] }),
    `${type} without a detail line keeps its old size`
  );
}
const bareOval = measureNode({ type: "attribute", label: "email", style: {} });
const detailedOval = measureNode({
  type: "attribute",
  label: "email",
  style: {},
  attributes: ["VARCHAR(150)", "UNIQUE"],
});
assert.ok(
  detailedOval.height > bareOval.height,
  "the detail line makes its oval taller, never shorter"
);
assert.ok(
  detailedOval.width >= bareOval.width,
  "a detail line never shrinks its oval"
);
const longTypeOval = measureNode({
  type: "attribute",
  label: "email",
  style: {},
  attributes: ["VARCHAR(255) CHARACTER SET utf8mb4"],
});
assert.ok(longTypeOval.width > bareOval.width, "a type wider than the name widens the oval");

// A relationship that names an undeclared entity adds it and says so.
const implicit = buildErDiagram({
  name: "Loose",
  entities: [{ name: "Customer", attributes: [] }],
  relationships: [
    { from: "Customer", to: "Invoice", label: "", fromCardinality: "1", toCardinality: "1" },
  ],
});
assert.equal(implicit.diagram.nodes.filter((node) => node.type === "entity").length, 2);
assert.equal(implicit.warnings.length, 1);
assertNoOverlap(implicit.diagram, "implicit entity");

/* ----------------------------------------------------------- placement --- */

const size = { width: 160, height: 72 };
assert.deepEqual(findFreePosition([], size), { x: 120, y: 120 });

const blocker = {
  id: "n1",
  type: "process",
  label: "Blocker",
  position: { x: 120, y: 120 },
  size,
};
const free = findFreePosition([blocker], size);
const displaced =
  free.x < blocker.position.x + size.width &&
  blocker.position.x < free.x + size.width &&
  free.y < blocker.position.y + size.height &&
  blocker.position.y < free.y + size.height;
assert.equal(displaced, false, "a new shape never lands on an existing one");

// Two chatbot additions in a row (no position given) must not stack.
let diagram = emptyDiagram("flowchart");
diagram = applyCommand(diagram, {
  action: ACTIONS.ADD_NODE,
  payload: { type: "process", label: "Validate order" },
}).diagram;
diagram = applyCommand(diagram, {
  action: ACTIONS.ADD_NODE,
  payload: { type: "decision", label: "Valid?" },
}).diagram;
diagram = applyCommand(diagram, {
  action: ACTIONS.ADD_NODE,
  payload: { type: "process", label: "Ship order" },
}).diagram;
assertNoOverlap(diagram, "chatbot additions");

// A shape dropped with the mouse keeps the spot the user chose.
const dropped = applyCommand(diagram, {
  action: ACTIONS.ADD_NODE,
  payload: { type: "process", label: "Dropped", position: { x: 400, y: 400 } },
});
assert.deepEqual(dropped.result.position, { x: 400, y: 400 });

// A relationship between two entities never covers a shape already between them.
let crowded = emptyDiagram("er");
for (const [id, label, x] of [
  ["s", "Student", 0],
  ["m", "Middle", 300],
  ["c", "Course", 600],
]) {
  crowded = applyCommand(crowded, {
    action: ACTIONS.ADD_NODE,
    payload: { id, type: "entity", label, position: { x, y: 200 } },
  }).diagram;
}
const paired = applyCommand(crowded, {
  action: ACTIONS.ADD_RELATIONSHIP,
  payload: { type: "relationship", source: "Student", target: "Course" },
});
assert.ok(paired.ok, paired.error);
assert.equal(paired.diagram.nodes.length, 4);
assert.equal(paired.diagram.edges.length, 2);
assertNoOverlap(paired.diagram, "relationship placement");

console.log("PlantUML import and placement checks passed");
