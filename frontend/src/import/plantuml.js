/**
 * PlantUML import.
 *
 * This is a reader for the PlantUML subset SmartSketch can actually draw, not a
 * full PlantUML implementation. It understands:
 *
 *  - UML class diagrams: class / interface / enum / annotation / abstract,
 *    packages, members in `{ }` blocks, and the association, inheritance,
 *    realization, composition, aggregation and dependency arrows.
 *  - UML use case diagrams: actor, usecase, and their arrows.
 *  - Entity-relationship diagrams: `entity Name { ... }` and crow's-foot
 *    relations, which become the ER relationship diamond between the two
 *    entities with both cardinalities preserved.
 *  - Activity diagrams in flowchart form: start / stop, `:action;`,
 *    if/else/endif.
 *  - State diagrams in flowchart form: `state Name`, `[*]` start and end.
 *
 * Anything else — sequence diagrams, mind maps, gantt charts, while loops,
 * notes — is reported as a warning or a clear error instead of being guessed
 * at, and nothing is imported when no shape could be read.
 */

import { createCanonicalEdge, createCanonicalNode, emptyDiagram } from "../schema/canonical.js";
import { layoutLayered } from "./graphLayout.js";

export class PlantUmlError extends Error {
  constructor(message, details = []) {
    super(message);
    this.name = "PlantUmlError";
    this.details = details;
  }
}

/** Cheap "does this look like PlantUML at all?" check for the import dialog. */
export function looksLikePlantUml(text) {
  if (typeof text !== "string") return false;
  const trimmed = text.trim();
  if (!trimmed || trimmed.startsWith("<")) return false;
  if (/@start\w+/i.test(trimmed)) return true;
  return /^\s*(abstract\s+class|class|interface|enum|annotation|package|namespace|actor|usecase|entity|state|start|stop)\b/mi.test(
    trimmed
  );
}

/* ------------------------------------------------------------ preprocess --- */

function prepare(source) {
  return String(source || "")
    .replace(/^\uFEFF/, "")
    .replace(/\/'[\s\S]*?'\//g, " ")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("'"));
}

const SEQUENCE_LINE = /^(participant|activate|deactivate|autonumber|alt|loop|opt|par|critical|break|group|destroy|create)\b/i;

function assertSupported(lines) {
  const other = lines.find((line) =>
    /@start(mindmap|wbs|gantt|json|yaml|salt|ditaa|jcckit|chronology|board)/i.test(line)
  );
  if (other) {
    throw new PlantUmlError(
      "That PlantUML diagram type is not supported. Supported: class, use case, entity-relationship, activity and state diagrams."
    );
  }
  const sequence = lines.find(
    (line) => SEQUENCE_LINE.test(line) || /->>|-->>|^\s*\w+\s*->\s*\w+\s*:/.test(line)
  );
  if (sequence) {
    throw new PlantUmlError(
      "Sequence diagrams cannot be drawn on this canvas (shapes and connectors only). Supported: class, use case, entity-relationship, activity and state diagrams.",
      [sequence]
    );
  }
}

/**
 * Only lines outside a `{ ... }` block can declare what the diagram is.
 * A member such as `state : VARCHAR` must not look like a `state` keyword.
 */
function topLevelLines(lines) {
  const out = [];
  let depth = 0;
  for (const line of lines) {
    if (!depth) out.push(line);
    for (const char of line) {
      if (char === "{") depth += 1;
      else if (char === "}") depth = Math.max(0, depth - 1);
    }
  }
  return out;
}

/** Which notation the source describes, decided before any shape is built. */
function detectFamily(allLines) {
  const lines = topLevelLines(allLines);
  const hasEr = lines.some(
    (line) => /^\s*entity\b/i.test(line) || /[|}{o]{1,2}(?:--|\.\.)[|}{o]{1,2}/.test(line)
  );
  const hasClass = lines.some((line) =>
    /^\s*(abstract\s+class|abstract|class|interface|enum|annotation|package|namespace)\b/i.test(line)
  );
  const hasUseCase = lines.some(
    (line) =>
      /^\s*(actor|usecase)\b/i.test(line) || /^\s*\([^)]+\)\s*(?:as\s+\w+)?\s*$/i.test(line)
  );
  const hasActivity = lines.some(
    (line) => /^(start|stop|end|if\s*\(|while\s*\(|repeat)\b/i.test(line) || /^:[^;]+;\s*$/.test(line)
  );
  const hasState = lines.some((line) => /^state\b/i.test(line) || /^\[\*\]\s*[-.]/.test(line));

  const uml = hasClass || hasUseCase;
  const flow = hasActivity || hasState;
  if (hasEr && uml) {
    throw new PlantUmlError(
      "This source mixes entity-relationship shapes with UML shapes, so it cannot be one diagram."
    );
  }
  if (hasEr && flow) {
    throw new PlantUmlError(
      "This source mixes entity-relationship shapes with activity or state shapes, so it cannot be one diagram."
    );
  }
  if (uml && flow) {
    throw new PlantUmlError(
      "This source mixes UML shapes with activity or state shapes, so it cannot be one diagram."
    );
  }
  if (hasEr) return "er";
  if (uml) return "uml";
  if (flow) return "flowchart";
  throw new PlantUmlError(
    "No shapes could be read. Start with @startuml and declare classes, entities, actors, states or activities."
  );
}

/* --------------------------------------------------------------- helpers --- */

const KEYWORD = /^(abstract\s+class|abstract|class|interface|enum|annotation|package|namespace|actor|usecase|state|entity|component|database|artifact|node|folder|frame|cloud)\b/i;

function keyOf(name) {
  return String(name || "").trim().toLowerCase();
}

function unquote(value) {
  return String(value || "").trim().replace(/^"(.*)"$/, "$1").trim();
}

/** `class "Members Only" as MC` -> { label: "Members Only", alias: "MC" }. */
function parseDeclaration(rest) {
  let text = String(rest || "").trim();
  let alias = null;

  const asMatch = text.match(/\s+as\s+("[^"]+"|[\w.$]+)\s*$/i);
  if (asMatch) {
    alias = unquote(asMatch[1]);
    text = text.slice(0, asMatch.index).trim();
  }

  if (/^\(.*\)$/.test(text)) {
    const label = unquote(text.slice(1, -1));
    return { label, alias: alias || label };
  }
  const quoted = text.match(/^"([^"]*)"$/);
  if (quoted) {
    const label = quoted[1].trim();
    return { label, alias: alias || label };
  }
  // `<<stereotype>> Name` and `Name <<stereotype>>`
  text = text.replace(/<<[^>]*>>/g, " ").replace(/\s+/g, " ").trim();
  const label = text || alias || "";
  return { label, alias: alias || label };
}

/** Split `A "1"` into its bare name and a quoted multiplicity. */
function parseEndpoint(raw) {
  const quotes = [...String(raw || "").matchAll(/"([^"]*)"/g)].map((match) => match[1].trim());
  const bare = String(raw || "")
    .replace(/"[^"]*"/g, " ")
    .replace(/<<[^>]*>>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!bare && quotes.length) return { name: quotes[0], multiplicity: "" };
  return { name: bare, multiplicity: quotes[0] || "" };
}

/** Index of `needle`, ignoring matches inside a quoted label. */
function indexOutsideQuotes(text, needle) {
  let quotes = 0;
  for (let i = 0; i <= text.length - needle.length; i += 1) {
    if (text[i] === '"') quotes += 1;
    if (quotes % 2 === 1) continue;
    if (text.startsWith(needle, i)) return i;
  }
  return -1;
}

function splitLabel(text) {
  const raw = String(text || "");
  const index = indexOutsideQuotes(raw, " : ");
  if (index === -1) return { body: raw.trim(), label: "" };
  return { body: raw.slice(0, index).trim(), label: unquote(raw.slice(index + 3).trim()) };
}

const CLASS_ARROWS = [
  "<|..",
  "..|>",
  "<|--",
  "--|>",
  "<-->",
  "<--",
  "-->",
  "<..",
  "..>",
  "*--",
  "--*",
  "o--",
  "--o",
  "--",
  "..",
];

function findClassArrow(line) {
  let best = null;
  for (const token of CLASS_ARROWS) {
    const index = indexOutsideQuotes(line, token);
    if (index === -1) continue;
    if (!best || index < best.index || (index === best.index && token.length > best.token.length)) {
      best = { token, index };
    }
  }
  return best;
}

const CROW = /([|}{o]{1,2})(--|\.\.)([|}{o]{1,2})/;

const CROW_LEFT = { "||": "1", "|o": "0..1", "}|": "1..*", "}o": "0..*", "o|": "0..1" };
const CROW_RIGHT = { "||": "1", "o|": "0..1", "|{": "1..*", "o{": "0..*", "|||": "1" };

function cardinality(token, side) {
  const table = side === "left" ? CROW_LEFT : CROW_RIGHT;
  if (table[token]) return table[token];
  const optional = token.includes("o");
  const many = token.includes("}") || token.includes("{");
  if (many) return optional ? "0..*" : "1..*";
  return optional ? "0..1" : "1";
}

/** Members of a `{ ... }` block: `+name: type` is an attribute, `+run()` a method. */
function parseMembers(lines) {
  const attributes = [];
  const methods = [];
  for (const raw of lines) {
    const line = String(raw || "").trim();
    if (!line) continue;
    if (/^(-{2,}|\.{2,}|={2,}|_{2,})$/.test(line)) continue;
    if (/^(note|end\s*note|legend|end\s*legend)\b/i.test(line)) continue;
    const cleaned = line
      .replace(/\{[^}]*\}/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) continue;
    if (cleaned.includes("(")) methods.push(cleaned);
    else attributes.push(cleaned);
  }
  return { attributes, methods };
}

/** Split `header { body }` blocks out of a line list, keeping everything else. */
function splitBlocks(lines) {
  const out = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    // `class A { +x }` on one line.
    const inline = line.match(/^(.+?)\{(.+)\}\s*$/);
    if (inline && !/\{\s*$/.test(line)) {
      out.push({
        header: inline[1].trim(),
        body: inline[2]
          .split(";")
          .map((part) => part.trim())
          .filter(Boolean),
      });
      continue;
    }
    if (!/\{\s*$/.test(line)) {
      out.push({ header: line, body: null });
      continue;
    }
    const header = line.replace(/\{\s*$/, "").trim();
    const body = [];
    let depth = 1;
    index += 1;
    for (; index < lines.length; index += 1) {
      const inner = lines[index];
      if (/^\}\s*;?$/.test(inner)) {
        depth -= 1;
        if (!depth) break;
      } else if (/\{\s*$/.test(inner)) {
        depth += 1;
        body.push(inner);
      } else {
        body.push(inner);
      }
    }
    out.push({ header, body });
  }
  return out;
}

function buildDiagram({ family, nodes, edges, name }) {
  const laidOut = layoutLayered(nodes, edges);
  const base = emptyDiagram(family);
  return {
    ...base,
    nodes: laidOut,
    edges,
    meta: { ...base.meta, name: name || "Imported diagram" },
  };
}

/* ------------------------------------------------------------------- UML --- */

function parseUml(lines, warnings) {
  const nodes = [];
  const edges = [];
  const registry = new Map();
  let nodeSeq = 0;
  let edgeSeq = 0;
  let name = "";

  const register = (node, keys) => {
    for (const key of keys) if (key) registry.set(keyOf(key), node);
    nodes.push(node);
    return node;
  };

  const create = (label, type, extra = {}) => {
    nodeSeq += 1;
    return createCanonicalNode({
      id: `pl_${nodeSeq}`,
      label,
      type,
      position: { x: 0, y: 0 },
      ...extra,
    });
  };

  const ensure = (label, type) => {
    const found = registry.get(keyOf(label));
    if (found) return found;
    return register(create(label, type), [label]);
  };

  const addEdge = (source, target, patch) => {
    edgeSeq += 1;
    edges.push(createCanonicalEdge({ id: `pl_e${edgeSeq}`, source: source.id, target: target.id, ...patch }));
  };

  const relation = (line) => {
    const crow = line.match(CROW);
    if (crow) {
      const left = parseEndpoint(line.slice(0, crow.index));
      const { body, label } = splitLabel(line.slice(crow.index + crow[0].length));
      const right = parseEndpoint(body);
      if (!left.name || !right.name) {
        warnings.push(`Could not read the relation: ${line}`);
        return;
      }
      addEdge(ensure(left.name, "class"), ensure(right.name, "class"), {
        label,
        startMarker: "none",
        endMarker: "none",
        sourceMultiplicity: cardinality(crow[1], "left"),
        targetMultiplicity: cardinality(crow[3], "right"),
      });
      return;
    }

    const arrow = findClassArrow(line);
    if (!arrow) {
      warnings.push(`Unsupported line skipped: ${line}`);
      return;
    }
    const { body: leftBody } = splitLabel(line.slice(0, arrow.index));
    const { body: rightBody, label } = splitLabel(line.slice(arrow.index + arrow.token.length));
    const left = parseEndpoint(leftBody);
    const right = parseEndpoint(rightBody);
    if (!left.name || !right.name) {
      warnings.push(`Could not read the relation: ${line}`);
      return;
    }

    const patch = {
      label,
      startMarker: "none",
      endMarker: "none",
      sourceMultiplicity: left.multiplicity,
      targetMultiplicity: right.multiplicity,
    };
    switch (arrow.token) {
      case "<|--":
        patch.startMarker = "hollowTriangle";
        patch.relationshipType = "inheritance";
        break;
      case "--|>":
        patch.endMarker = "hollowTriangle";
        patch.relationshipType = "inheritance";
        break;
      case "<|..":
        patch.startMarker = "hollowTriangle";
        patch.lineStyle = "dashed";
        patch.relationshipType = "realization";
        break;
      case "..|>":
        patch.endMarker = "hollowTriangle";
        patch.lineStyle = "dashed";
        patch.relationshipType = "realization";
        break;
      case "*--":
        patch.startMarker = "diamond";
        patch.relationshipType = "composition";
        break;
      case "--*":
        patch.endMarker = "diamond";
        patch.relationshipType = "composition";
        break;
      case "o--":
        patch.startMarker = "hollowDiamond";
        patch.relationshipType = "aggregation";
        break;
      case "--o":
        patch.endMarker = "hollowDiamond";
        patch.relationshipType = "aggregation";
        break;
      case "-->":
        patch.endMarker = "arrow";
        patch.relationshipType = "association";
        break;
      case "<--":
        patch.startMarker = "arrow";
        patch.relationshipType = "association";
        break;
      case "<-->":
        patch.startMarker = "arrow";
        patch.endMarker = "arrow";
        patch.relationshipType = "association";
        break;
      case "..>":
        patch.endMarker = "arrow";
        patch.lineStyle = "dashed";
        patch.relationshipType = "dependency";
        break;
      case "<..":
        patch.startMarker = "arrow";
        patch.lineStyle = "dashed";
        patch.relationshipType = "dependency";
        break;
      case "..":
        patch.lineStyle = "dashed";
        patch.relationshipType = "association";
        break;
      default:
        patch.relationshipType = "association";
    }
    addEdge(ensure(left.name, "class"), ensure(right.name, "class"), patch);
  };

  for (const entry of splitBlocks(lines)) {
    const header = entry.header;
    if (!header || /^@(start|end)\w+/i.test(header) || /^(@enduml|end)\s*$/i.test(header)) continue;
    if (/^title\s+/i.test(header)) {
      name = header.replace(/^title\s+/i, "").trim();
      continue;
    }
    if (
      /^(skinparam|hide|show|scale|!theme|left to right direction|top to bottom direction|allow_mixing|allowmixing|set separator|header|footer|caption|legend|end\s*legend|note|end\s*note)\b/i.test(
        header
      )
    ) {
      if (/^note\b/i.test(header)) warnings.push("Notes are not imported.");
      continue;
    }

    const match = header.match(KEYWORD);
    if (match) {
      const keyword = match[1].toLowerCase().replace(/\s+/g, " ");
      const decl = parseDeclaration(header.slice(match[0].length));
      const members = entry.body ? parseMembers(entry.body) : { attributes: [], methods: [] };
      const base = { attributes: members.attributes, methods: members.methods };
      let type = "class";
      let label = decl.label || decl.alias;

      if (keyword === "interface") type = "interface";
      else if (keyword === "package" || keyword === "namespace" || keyword === "folder" || keyword === "frame") type = "package";
      else if (keyword === "actor") type = "actor";
      else if (keyword === "usecase") type = "usecase";
      else if (keyword === "enum") label = `«enum» ${label}`;
      else if (keyword === "annotation") label = `«annotation» ${label}`;
      else if (keyword === "abstract" || keyword === "abstract class") type = "abstractClass";
      else if (keyword === "component" || keyword === "artifact" || keyword === "node") type = "class";
      else if (keyword === "database") {
        type = "cylinder";
        register(create(decl.label || decl.alias, type), [decl.alias, decl.label]);
        continue;
      } else if (keyword === "cloud") {
        register(create(decl.label || decl.alias, "cloud"), [decl.alias, decl.label]);
        continue;
      } else if (keyword === "state") type = "roundedRectangle";

      if (!label) {
        warnings.push(`A ${keyword} had no name and was skipped.`);
        continue;
      }
      register(create(label, type, base), [decl.alias, decl.label]);
      continue;
    }

    // A bare `(Use the system)` is a use case declaration in PlantUML.
    const bareUsecase = header.match(/^\(([^()]+)\)$/);
    if (bareUsecase) {
      const label = unquote(bareUsecase[1]);
      if (label) register(create(label, "usecase"), [label]);
      continue;
    }

    relation(header);
  }

  if (!nodes.length) {
    throw new PlantUmlError("No classes, actors or use cases were found in that PlantUML.");
  }
  return { family: "uml", nodes, edges, warnings, name };
}

/* -------------------------------------------------------------------- ER --- */

function parseEr(lines, warnings) {
  const nodes = [];
  const edges = [];
  const registry = new Map();
  let nodeSeq = 0;
  let edgeSeq = 0;
  let name = "";

  const register = (node, keys) => {
    for (const key of keys) if (key) registry.set(keyOf(key), node);
    nodes.push(node);
  };
  const create = (label, type, extra = {}) => {
    nodeSeq += 1;
    return createCanonicalNode({
      id: `pl_${nodeSeq}`,
      label,
      type,
      position: { x: 0, y: 0 },
      ...extra,
    });
  };
  const ensure = (label) => registry.get(keyOf(label)) || (() => {
    const node = create(label, "entity");
    register(node, [label]);
    return node;
  })();

  const addEdge = (source, target, patch) => {
    edgeSeq += 1;
    edges.push(createCanonicalEdge({ id: `pl_e${edgeSeq}`, source: source.id, target: target.id, ...patch }));
  };

  for (const entry of splitBlocks(lines)) {
    const header = entry.header;
    if (!header || /^@(start|end)\w+/i.test(header)) continue;
    if (/^title\s+/i.test(header)) {
      name = header.replace(/^title\s+/i, "").trim();
      continue;
    }
    if (/^(skinparam|hide|show|scale|!theme|left to right direction|top to bottom direction|allow_mixing|allowmixing|note|end\s*note)\b/i.test(header)) {
      if (/^note\b/i.test(header)) warnings.push("Notes are not imported.");
      continue;
    }

    const match = header.match(KEYWORD);
    if (match && /^(entity|class|component|node)\b/i.test(match[1])) {
      const decl = parseDeclaration(header.slice(match[0].length));
      const members = entry.body ? parseMembers(entry.body) : { attributes: [], methods: [] };
      const label = decl.label || decl.alias;
      if (!label) {
        warnings.push("An entity had no name and was skipped.");
        continue;
      }
      // Entity internals are attributes of the entity, not UML methods.
      register(
        create(label, "entity", {
          attributes: [...members.attributes, ...members.methods],
        }),
        [decl.alias, decl.label]
      );
      continue;
    }

    const crow = header.match(CROW);
    if (crow) {
      const left = parseEndpoint(header.slice(0, crow.index));
      const { body, label } = splitLabel(header.slice(crow.index + crow[0].length));
      const right = parseEndpoint(body);
      if (!left.name || !right.name) {
        warnings.push(`Could not read the relation: ${header}`);
        continue;
      }
      const leftCard = cardinality(crow[1], "left");
      const rightCard = cardinality(crow[3], "right");
      const leftNode = ensure(left.name);
      const rightNode = ensure(right.name);
      // ER notation is entity — diamond — entity, never a bare line.
      const diamond = create(label || "Relationship", "relationship");
      register(diamond, []);
      addEdge(leftNode, diamond, { startMarker: "none", endMarker: "none", targetMultiplicity: leftCard });
      addEdge(diamond, rightNode, { startMarker: "none", endMarker: "none", sourceMultiplicity: rightCard });
      continue;
    }

    const arrow = findClassArrow(header);
    if (arrow && arrow.token !== "--" && arrow.token !== "..") {
      const left = parseEndpoint(header.slice(0, arrow.index));
      const { body, label } = splitLabel(header.slice(arrow.index + arrow.token.length));
      const right = parseEndpoint(body);
      if (left.name && right.name) {
        addEdge(ensure(left.name), ensure(right.name), { label, startMarker: "none", endMarker: "none" });
        continue;
      }
    }

    warnings.push(`Unsupported line skipped: ${header}`);
  }

  if (!nodes.length) {
    throw new PlantUmlError("No entities were found in that PlantUML.");
  }
  return { family: "er", nodes, edges, warnings, name };
}

/* ------------------------------------------------------- activity / state --- */

function parseFlow(lines, warnings) {
  const nodes = [];
  const edges = [];
  const registry = new Map();
  let nodeSeq = 0;
  let edgeSeq = 0;
  let name = "";
  let frontier = [];
  const branches = [];
  // `[*]` and `state` both mark a state diagram, whose shapes are rounded rather
  // than plain activity boxes.
  const stateMode = lines.some((line) => /^state\b/i.test(line) || /\[\*\]/.test(line));

  const register = (node, keys) => {
    for (const key of keys) if (key) registry.set(keyOf(key), node);
    nodes.push(node);
    return node;
  };
  const create = (label, type) => {
    nodeSeq += 1;
    return createCanonicalNode({
      id: `pl_${nodeSeq}`,
      label,
      type,
      position: { x: 0, y: 0 },
    });
  };
  const addEdge = (source, target, patch = {}) => {
    edgeSeq += 1;
    edges.push(createCanonicalEdge({ id: `pl_e${edgeSeq}`, source: source.id, target: target.id, ...patch }));
  };
  const connectFrontier = (target) => {
    for (const step of frontier) {
      if (step.id === target.id) continue;
      addEdge(nodes.find((node) => node.id === step.id), target, { label: step.label || "" });
    }
    frontier = [{ id: target.id, label: "" }];
  };
  const ensure = (label, type = stateMode ? "roundedRectangle" : "process") =>
    registry.get(keyOf(label)) || (() => {
      const node = create(label, type);
      register(node, [label]);
      return node;
    })();

  let startNode = null;
  let endNode = null;
  const startNodeFor = () => {
    if (!startNode) startNode = register(create("Start", "terminator"), []);
    return startNode;
  };
  const endNodeFor = () => {
    if (!endNode) endNode = register(create("End", "terminator"), []);
    return endNode;
  };

  for (const line of lines) {
    if (!line || /^@(start|end)\w+/i.test(line)) continue;
    if (/^title\s+/i.test(line)) {
      name = line.replace(/^title\s+/i, "").trim();
      continue;
    }
    if (
      /^(skinparam|hide|show|scale|!theme|left to right direction|top to bottom direction|allow_mixing|allowmixing|note|end\s*note)\b/i.test(
        line
      )
    ) {
      if (/^note\b/i.test(line)) warnings.push("Notes are not imported.");
      continue;
    }

    const stateMatch = line.match(/^state\s+(.+)$/i);
    if (stateMatch) {
      const decl = parseDeclaration(stateMatch[1]);
      if (decl.label) register(create(decl.label, "roundedRectangle"), [decl.alias, decl.label]);
      continue;
    }

    if (/^start$/i.test(line)) {
      const start = startNodeFor();
      frontier = [{ id: start.id, label: "" }];
      continue;
    }
    if (/^(stop|end)$/i.test(line)) {
      const stop = endNodeFor();
      connectFrontier(stop);
      frontier = [];
      continue;
    }

    const action = line.match(/^(?:\|([^|]*)\|)?\s*:([^;]+);$/);
    if (action) {
      const label = action[2].trim();
      const node = register(create(label, "process"), [`action:${nodes.length}`]);
      connectFrontier(node);
      continue;
    }

    const decision = line.match(/^if\s*\((.+?)\)\s*(?:then\s*\((.+?)\))?$/i);
    if (decision) {
      const node = create(decision[1].trim(), "decision");
      register(node, []);
      connectFrontier(node);
      branches.push({ decision: node, ends: [] });
      frontier = [{ id: node.id, label: decision[2] ? decision[2].trim() : "yes" }];
      continue;
    }
    if (/^else\b/i.test(line)) {
      const branch = branches[branches.length - 1];
      if (!branch) {
        warnings.push("An 'else' without 'if' was skipped.");
        continue;
      }
      branch.ends.push(frontier);
      const label = line.match(/^else\s*(?:\((.+?)\))?/i)?.[1];
      frontier = [{ id: branch.decision.id, label: label ? label.trim() : "no" }];
      continue;
    }
    if (/^endif$/i.test(line)) {
      const branch = branches.pop();
      if (!branch) {
        warnings.push("An 'endif' without 'if' was skipped.");
        continue;
      }
      frontier = [...branch.ends.flat(), ...frontier];
      continue;
    }
    if (/^(while|repeat|fork|split|endwhile|repeat\s+while|end\s*merge|kill)\b/i.test(line)) {
      warnings.push(`Loop and fork constructs are not imported: ${line}`);
      continue;
    }

    const arrow = findClassArrow(line);
    if (arrow) {
      const left = parseEndpoint(line.slice(0, arrow.index));
      const { body, label } = splitLabel(line.slice(arrow.index + arrow.token.length));
      const right = parseEndpoint(body);
      if (!left.name || !right.name) {
        warnings.push(`Could not read the relation: ${line}`);
        continue;
      }
      const leftNode = left.name === "[*]" ? startNodeFor() : ensure(left.name);
      const rightNode = right.name === "[*]" ? endNodeFor() : ensure(right.name);
      addEdge(leftNode, rightNode, { label, startMarker: "none", endMarker: "arrow" });
      frontier = right.name === "[*]" ? [] : [{ id: rightNode.id, label: "" }];
      continue;
    }

    warnings.push(`Unsupported line skipped: ${line}`);
  }

  if (frontier.length) {
    const stop = endNodeFor();
    connectFrontier(stop);
  }
  if (!nodes.length) {
    throw new PlantUmlError("No activities or states were found in that PlantUML.");
  }
  return { family: "flowchart", nodes, edges, warnings, name };
}

/* ------------------------------------------------------------------ entry --- */

/**
 * Read PlantUML into a canonical diagram plus what was skipped.
 * Throws PlantUmlError when the source cannot become a diagram at all.
 */
export function parsePlantUml(source) {
  const lines = prepare(source);
  if (!lines.length) throw new PlantUmlError("There is no PlantUML to read.");
  assertSupported(lines);
  const family = detectFamily(lines);
  const warnings = [];

  const parsed =
    family === "uml"
      ? parseUml(lines, warnings)
      : family === "er"
        ? parseEr(lines, warnings)
        : parseFlow(lines, warnings);

  const diagram = buildDiagram({
    family: parsed.family,
    nodes: parsed.nodes,
    edges: parsed.edges,
    name: parsed.name,
  });

  return {
    family: parsed.family,
    diagram,
    warnings: [...new Set([...warnings, ...parsed.warnings])],
    stats: { shapes: diagram.nodes.length, connectors: diagram.edges.length },
  };
}
