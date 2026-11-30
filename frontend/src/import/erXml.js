/**
 * `<erDiagram>` schema XML import.
 *
 * A compact, hand-written dialect for entity-relationship schemas:
 *
 *   <?xml version="1.0" encoding="UTF-8"?>
 *   <erDiagram name="EcommerceSystem">
 *     <entities>
 *       <entity name="Customer">
 *         <attributes>
 *           <attribute name="customer_id" type="INT" key="PK" required="true" />
 *         </attributes>
 *       </entity>
 *     </entities>
 *     <relationships>
 *       <relationship from="Customer" to="Order" cardinality="1:N" name="places" />
 *     </relationships>
 *   </erDiagram>
 *
 * Reading happens in two steps on purpose: `readErSchema` (browser, DOMParser)
 * turns the document into plain data, and `buildErDiagram` (pure) turns that
 * data into canonical ER shapes. The pure half is what the checks exercise.
 *
 * The ER vocabulary of this canvas is Chen-style: an entity is a rectangle, an
 * attribute is an oval wired to its owner, and a relationship is a diamond
 * between two entities with a cardinality at each end.
 */

import { createCanonicalEdge, createCanonicalNode, emptyDiagram } from "../schema/canonical.js";
import { layoutLayered } from "./graphLayout.js";

const MAX_XML_LENGTH = 4 * 1024 * 1024;

class ErSchemaError extends Error {
  constructor(message) {
    super(message);
    this.name = "ErSchemaError";
  }
}

/** Cheap check: an `<erDiagram>` document with entities, not draw.io XML. */
export function looksLikeErSchemaXml(text) {
  if (typeof text !== "string") return false;
  const trimmed = text.trim();
  if (trimmed.length < 16 || trimmed.length > MAX_XML_LENGTH) return false;
  if (!trimmed.startsWith("<")) return false;
  return /<erDiagram[\s>]/i.test(trimmed) && /<entity[\s>]/i.test(trimmed);
}

/* ------------------------------------------------------------- reading ---- */

const nameOf = (element, attribute = "name") => (element?.getAttribute(attribute) || "").trim();

function childElement(parent, name) {
  for (const element of parent?.children || []) {
    if (String(element.tagName).toLowerCase() === name) return element;
  }
  return null;
}

function childElements(parent, name) {
  return [...(parent?.children || [])].filter(
    (element) => String(element.tagName).toLowerCase() === name
  );
}

/** `key="PK"` -> "PK", "FK" or "UNIQUE"; anything else draws nothing. */
function keyOf(attribute) {
  const key = nameOf(attribute, "key").toUpperCase();
  return key === "PK" || key === "FK" || key === "UNIQUE" ? key : "";
}

/** Read a parsed `<erDiagram>` document into plain data. */
function readErSchema(doc, warnings) {
  const root = doc?.documentElement;
  if (!root) throw new ErSchemaError("The XML has no root element.");
  if (String(root.tagName).toLowerCase() !== "erdiagram") {
    throw new ErSchemaError("That is not an <erDiagram> document.");
  }

  const schema = { name: nameOf(root) || "ER diagram", entities: [], relationships: [] };

  for (const element of childElements(childElement(root, "entities") || root, "entity")) {
    const name = nameOf(element);
    if (!name) {
      warnings.push("An entity without a name was skipped.");
      continue;
    }

    const attributes = childElements(childElement(element, "attributes") || element, "attribute")
      .map((attribute) => ({
        name: nameOf(attribute),
        type: nameOf(attribute, "type"),
        key: keyOf(attribute),
      }))
      .filter((attribute) => attribute.name);

    schema.entities.push({ name, attributes });
  }

  const relationHost = childElement(root, "relationships");
  for (const element of childElements(relationHost, "relationship")) {
    const from = nameOf(element, "from");
    const to = nameOf(element, "to");
    if (!from || !to) {
      warnings.push("A relationship without both a from and a to entity was skipped.");
      continue;
    }
    const [fromCardinality, toCardinality] = splitCardinality(nameOf(element, "cardinality"));
    schema.relationships.push({
      from,
      to,
      label: nameOf(element),
      fromCardinality,
      toCardinality,
    });
  }

  if (!schema.entities.length) {
    throw new ErSchemaError("No <entity> elements were found in that <erDiagram>.");
  }
  return schema;
}

/* ---------------------------------------------------------------- cards --- */

const CARDINALITY = {
  "1": "1",
  one: "1",
  n: "*",
  m: "*",
  many: "*",
  "*": "*",
  "0..1": "0..1",
  "1..*": "1..*",
  "1..n": "1..*",
  "0..*": "0..*",
  "0..n": "0..*",
};

function card(token) {
  const value = String(token || "").trim().toLowerCase();
  return CARDINALITY[value] ?? value;
}

/** "1:N", "1..*", "one-to-many", "1 to N" -> a cardinality for each end. */
export function splitCardinality(value) {
  const raw = String(value || "").trim();
  if (!raw) return ["", ""];
  // "one-to-many" and "1 to N" both read as "1:N".
  const normalized = raw.replace(/\s*-?\s*\bto\b\s*-?\s*/gi, ":");
  const parts = normalized.split(/\s*(?::|->|--|—|-)\s*/).filter(Boolean);
  if (parts.length === 1) {
    // A single token says nothing about the other end.
    return [card(parts[0]), ""];
  }
  return [card(parts[0]), card(parts[1])];
}

/* --------------------------------------------------------------- build ---- */

/** Plain schema -> ER shapes: entities, their attribute ovals, relationship diamonds. */
export function buildErDiagram(schema) {
  const warnings = [];
  const nodes = [];
  const edges = [];
  let seq = 0;

  const makeNode = (label, type, extra = {}) =>
    createCanonicalNode({
      id: `erx_${(seq += 1)}`,
      label,
      type,
      position: { x: 0, y: 0 },
      ...extra,
    });
  const connect = (source, target, patch = {}) =>
    edges.push(
      createCanonicalEdge({
        id: `erx_e${edges.length + 1}`,
        source: source.id,
        target: target.id,
        arrow: "none",
        startMarker: "none",
        endMarker: "none",
        ...patch,
      })
    );

  // One rectangle per entity name, however often the name is mentioned.
  const entities = new Map();
  const entityNode = (name) => {
    const key = String(name || "").trim().toLowerCase();
    let node = entities.get(key);
    if (!node) {
      node = makeNode(String(name).trim(), "entity");
      entities.set(key, node);
      nodes.push(node);
    }
    return node;
  };
  const isDeclared = (name) => entities.has(String(name || "").trim().toLowerCase());

  for (const entity of schema.entities) {
    const node = entityNode(entity.name);
    for (const attribute of entity.attributes || []) {
      // The oval holds the name; its type and key sit under it.
      const detail = [attribute.type, attribute.key].filter(Boolean);
      const attributeNode = makeNode(attribute.name, "attribute", { attributes: detail });
      nodes.push(attributeNode);
      connect(node, attributeNode);
    }
  }

  for (const relationship of schema.relationships || []) {
    for (const name of [relationship.from, relationship.to]) {
      if (!isDeclared(name)) {
        warnings.push(`"${name}" was not declared as an entity; it was added.`);
      }
    }
    const from = entityNode(relationship.from);
    const to = entityNode(relationship.to);
    const diamond = makeNode(relationship.label || "Relationship", "relationship");
    nodes.push(diamond);
    connect(from, diamond, { targetMultiplicity: card(relationship.fromCardinality) });
    connect(diamond, to, { sourceMultiplicity: card(relationship.toCardinality) });
  }

  const base = emptyDiagram("er");
  const diagram = {
    ...base,
    nodes: layoutLayered(nodes, edges),
    edges,
    meta: { ...base.meta, name: schema.name || "ER diagram" },
  };

  return {
    diagram,
    stats: { shapes: diagram.nodes.length, connectors: diagram.edges.length },
    warnings,
  };
}

/** Read schema XML into a canonical ER diagram (browser only). */
export function parseErSchemaXml(text) {
  if (typeof text !== "string" || !text.trim()) {
    throw new ErSchemaError("There is nothing to import.");
  }
  if (text.length > MAX_XML_LENGTH) {
    throw new ErSchemaError("That XML is too large to import (limit 4 MB).");
  }
  if (!looksLikeErSchemaXml(text)) {
    throw new ErSchemaError("That is not an <erDiagram> schema.");
  }
  if (typeof DOMParser === "undefined") {
    throw new ErSchemaError("This browser cannot read XML.");
  }

  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror")[0]) {
    throw new ErSchemaError("The XML is malformed and could not be read.");
  }

  const warnings = [];
  const schema = readErSchema(doc, warnings);
  const built = buildErDiagram(schema);
  return {
    schema,
    diagram: built.diagram,
    stats: built.stats,
    warnings: [...new Set([...warnings, ...built.warnings])],
  };
}
