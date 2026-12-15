import { emptyDiagram } from "../schema/canonical";

const TEMPLATE_DEFINITIONS = {
  "approval-flow": {
    type: "flowchart",
    title: "Approval flow",
    pageName: "Approval flow",
    body: "Start, decision, approve and reject branches.",
    nodes: [
      { id: "start", type: "terminator", label: "Start", position: { x: 80, y: 40 }, size: { width: 150, height: 64 } },
      { id: "request", type: "process", label: "Submit request", position: { x: 80, y: 160 }, size: { width: 170, height: 72 } },
      { id: "approved", type: "decision", label: "Approved?", position: { x: 90, y: 290 }, size: { width: 150, height: 100 } },
      { id: "yes", type: "process", label: "Approve", position: { x: 340, y: 305 }, size: { width: 150, height: 68 } },
      { id: "no", type: "process", label: "Reject", position: { x: -170, y: 305 }, size: { width: 150, height: 68 } },
      { id: "end", type: "terminator", label: "Complete", position: { x: 80, y: 470 }, size: { width: 150, height: 64 } },
    ],
    edges: [
      { id: "e1", source: "start", target: "request", arrow: "forward" },
      { id: "e2", source: "request", target: "approved", arrow: "forward" },
      { id: "e3", source: "approved", target: "yes", label: "Yes", arrow: "forward" },
      { id: "e4", source: "approved", target: "no", label: "No", arrow: "forward" },
      { id: "e5", source: "yes", target: "end", arrow: "forward" },
      { id: "e6", source: "no", target: "end", arrow: "forward" },
    ],
  },
  "order-pipeline": {
    type: "dfd",
    title: "Order pipeline",
    pageName: "Order pipeline",
    body: "Customer, process, data store and outputs.",
    nodes: [
      { id: "customer", type: "externalEntity", label: "Customer", position: { x: 30, y: 170 }, size: { width: 150, height: 72 } },
      { id: "order", type: "dfdProcess", label: "Process order", position: { x: 280, y: 170 }, size: { width: 170, height: 90 } },
      { id: "store", type: "dataStore", label: "Orders", position: { x: 560, y: 170 }, size: { width: 160, height: 72 } },
      { id: "result", type: "externalEntity", label: "Confirmation", position: { x: 840, y: 170 }, size: { width: 170, height: 72 } },
    ],
    edges: [
      { id: "e1", source: "customer", target: "order", label: "Order", arrow: "forward" },
      { id: "e2", source: "order", target: "store", label: "Save", arrow: "forward" },
      { id: "e3", source: "store", target: "order", label: "Status", arrow: "forward" },
      { id: "e4", source: "order", target: "result", label: "Receipt", arrow: "forward" },
    ],
  },
  "library-schema": {
    type: "er",
    title: "Library schema",
    pageName: "Library schema",
    body: "Books, members and loans with cardinalities.",
    nodes: [
      { id: "book", type: "entity", label: "Book", position: { x: 50, y: 100 }, size: { width: 160, height: 76 } },
      { id: "loan", type: "relationship", label: "Borrows", position: { x: 300, y: 110 }, size: { width: 150, height: 100 } },
      { id: "member", type: "entity", label: "Member", position: { x: 540, y: 100 }, size: { width: 160, height: 76 } },
      { id: "isbn", type: "attribute", label: "ISBN", position: { x: 60, y: 300 }, size: { width: 140, height: 64 } },
      { id: "memberId", type: "attribute", label: "Member ID", position: { x: 550, y: 300 }, size: { width: 150, height: 64 } },
    ],
    edges: [
      { id: "e1", source: "book", target: "loan", arrow: "none" },
      { id: "e2", source: "loan", target: "member", arrow: "none" },
      { id: "e3", source: "book", target: "isbn", arrow: "none" },
      { id: "e4", source: "member", target: "memberId", arrow: "none" },
    ],
  },
  "domain-model": {
    type: "uml",
    title: "Domain model",
    pageName: "Domain model",
    body: "Classes, attributes and an actor for use cases.",
    nodes: [
      { id: "user", type: "actor", label: "User", position: { x: 30, y: 170 }, size: { width: 120, height: 150 } },
      { id: "account", type: "class", label: "Account", attributes: ["email: string", "active: boolean"], methods: ["login()", "logout()"], position: { x: 260, y: 100 }, size: { width: 240, height: 180 } },
      { id: "profile", type: "class", label: "Profile", attributes: ["name: string"], methods: ["update()"], position: { x: 620, y: 100 }, size: { width: 210, height: 180 } },
    ],
    edges: [
      { id: "e1", source: "user", target: "account", label: "uses", arrow: "forward" },
      { id: "e2", source: "account", target: "profile", label: "has", arrow: "forward" },
    ],
  },
};

export const TEMPLATES = Object.entries(TEMPLATE_DEFINITIONS).map(([id, template]) => ({
  id,
  type: template.type,
  title: template.title,
  pageName: template.pageName,
  body: template.body,
}));

export function templateById(id) {
  return TEMPLATE_DEFINITIONS[id] || null;
}

export function templateDiagram(id) {
  const template = templateById(id);
  if (!template) return null;
  const base = emptyDiagram(template.type);
  return structuredClone({
    ...base,
    meta: { ...base.meta, name: template.title },
    nodes: template.nodes,
    edges: template.edges,
  });
}
