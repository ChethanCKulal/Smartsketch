import { ACTIONS } from "../../canvas/commands/types.js";
import { CATALOG_TYPES, SHAPE_LIBRARY, TYPE_LABELS } from "../../canvas/shapeCatalog.js";
import { FAMILY_DEFAULTS, FAMILY_NODE_TYPES, enforceFamily } from "../../schema/canonical.js";

const COLORS = {
  red: "#8b3a3a",
  blue: "#2a4a72",
  green: "#2f5a45",
  yellow: "#7a6a2a",
  orange: "#7a4a28",
  purple: "#4a3a72",
  gray: "#3a4554",
  grey: "#3a4554",
  white: "#dce6f2",
  black: "#121820",
};

const FAMILY_LABELS = {
  flowchart: "flowchart",
  er: "ER",
  uml: "UML",
  dfd: "DFD",
};

/**
 * General shapes are offered by every family, so they are the fallback: a term
 * is only answered from this table when the active notation has no shape of
 * its own for it.
 */
const GENERAL_ALIASES = {
  rectangle: "rectangle",
  box: "rectangle",
  square: "rectangle",
  "rounded rectangle": "roundedRectangle",
  "rounded box": "roundedRectangle",
  ellipse: "ellipse",
  circle: "ellipse",
  oval: "ellipse",
  diamond: "diamond",
  rhombus: "diamond",
  triangle: "triangle",
  "inverted triangle": "invertedTriangle",
  hexagon: "hexagon",
  pentagon: "pentagon",
  octagon: "octagon",
  parallelogram: "parallelogram",
  trapezoid: "trapezoid",
  cylinder: "cylinder",
  cloud: "cloud",
  star: "star",
  callout: "callout",
  comment: "callout",
  "sticky note": "stickyNote",
  note: "stickyNote",
  postit: "stickyNote",
  "multiple documents": "multipleDocument",
  documents: "multipleDocument",
  text: "text",
  label: "text",
};

/**
 * Each notation's own shapes, keyed by the words a user is likely to type.
 * These are consulted before the general table, so "process" is a DFD process
 * inside a DFD and a flowchart process inside a flowchart.
 */
const FAMILY_ALIASES = {
  flowchart: {
    process: "process",
    step: "process",
    action: "process",
    activity: "process",
    decision: "decision",
    condition: "decision",
    branch: "decision",
    if: "decision",
    terminator: "terminator",
    start: "terminator",
    end: "terminator",
    stop: "terminator",
    io: "io",
    "input/output": "io",
    "input output": "io",
    input: "io",
    output: "io",
    data: "io",
    document: "document",
    report: "document",
    database: "database",
    db: "database",
    storage: "database",
    "predefined process": "predefinedProcess",
    subroutine: "predefinedProcess",
    "manual operation": "manualOperation",
    manual: "manualOperation",
    preparation: "preparation",
    connector: "connector",
    "off-page connector": "offPageConnector",
    offpage: "offPageConnector",
  },
  er: {
    entity: "entity",
    table: "entity",
    "weak entity": "weakEntity",
    weak: "weakEntity",
    relationship: "relationship",
    relation: "relationship",
    associate: "relationship",
    attribute: "attribute",
    field: "attribute",
    column: "attribute",
    "multivalued attribute": "multivaluedAttribute",
    multivalued: "multivaluedAttribute",
    "derived attribute": "derivedAttribute",
    derived: "derivedAttribute",
  },
  uml: {
    class: "class",
    "abstract class": "abstractClass",
    abstract: "abstractClass",
    interface: "interface",
    package: "package",
    namespace: "package",
    actor: "actor",
    usecase: "usecase",
    "use case": "usecase",
  },
  dfd: {
    process: "dfdProcess",
    dfdprocess: "dfdProcess",
    bubble: "dfdProcess",
    function: "dfdProcess",
    "external entity": "externalEntity",
    externalentity: "externalEntity",
    entity: "externalEntity",
    source: "externalEntity",
    sink: "externalEntity",
    "data store": "dataStore",
    datastore: "dataStore",
    store: "dataStore",
    "data flow": "dataFlow",
    dataflow: "dataFlow",
    flow: "dataFlow",
  },
};

const FAMILY_HELP = {
  flowchart: [
    "Add Start terminator",
    "Add Validate order decision",
    "Add Ship order process",
    "Add Order database",
    "Connect Start to Validate order",
    "Delete Ship order",
    "Rename Start to Begin",
    "Move Ship order down",
    "Change Start color to green",
    "Resize Ship order",
    "Undo",
  ],
  er: [
    "Add Student entity",
    "Add Name attribute to Student",
    "Add Relationship between Student and Course",
    "Connect Student to Course",
    "Delete the relationship",
    "Rename Student to Customer",
    "Move Student left",
    "Change student color to blue",
    "Undo",
  ],
  uml: [
    "Add Student class",
    "Add abstract class Base",
    "Add Teacher actor",
    "Add Name attribute to Student",
    "Connect Student to Course",
    "Change Student to interface",
    "Delete Course",
    "Move Teacher right",
    "Undo",
  ],
  dfd: [
    "Add Order process",
    "Add Customer external entity",
    "Add Orders data store",
    "Connect Order to Orders",
    "Delete the data store",
    "Move Order right",
    "Change Orders color to blue",
    "Undo",
  ],
};

const GENERAL_HELP = [
  "Add rectangle",
  "Add sticky note",
  "Move rectangle left",
  "Change rectangle color to blue",
  "Delete the cloud",
  "Undo",
];

function sanitize(input) {
  return String(input || "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

function normalizeTerm(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function catalogItems(family) {
  return SHAPE_LIBRARY.find((group) => (group.family || null) === (family || null))?.items || [];
}

function matches(item, term) {
  return item.type.toLowerCase() === term || normalizeTerm(item.label) === term;
}

function familyOf(diagramType) {
  return FAMILY_NODE_TYPES[diagramType] ? diagramType : null;
}

/**
 * Resolve a word the user typed into a shape type for the active diagram.
 *
 * The active family is asked first, then the general shapes every family
 * shares, then (for a notation shape named from another family) the closest
 * counterpart in this family. Returns null when nothing matches, so callers
 * can decide whether that is an error or the family default.
 */
export function resolveType(rawTerm, diagramType) {
  const term = normalizeTerm(rawTerm);
  if (!term) return null;
  const family = familyOf(diagramType);

  if (family) {
    const alias = FAMILY_ALIASES[family]?.[term];
    if (alias && FAMILY_NODE_TYPES[family].includes(alias)) return alias;
    const own = catalogItems(family).find((item) => matches(item, term));
    if (own) return own.type;
  }

  const general = GENERAL_ALIASES[term];
  if (general) return general;
  const shared = catalogItems(null).find((item) => matches(item, term));
  if (shared) return shared.type;

  // A notation shape named from outside this family ("entity" while drawing a
  // flowchart) still lands inside the active vocabulary instead of failing.
  const known =
    CATALOG_TYPES.find((type) => type.toLowerCase() === term) ||
    SHAPE_LIBRARY.flatMap((group) => group.items).find(
      (item) => normalizeTerm(item.label) === term
    )?.type;
  if (!known) return null;
  return family ? enforceFamily(known, family) : known;
}

/**
 * Split "Student entity" into a label and a type, trying the trailing words
 * first ("Student entity") and the leading words second ("external entity
 * Customer"). A phrase that is only a type keeps that shape's own label.
 */
function typeFromWords(words, diagramType, fromEnd) {
  const limit = Math.min(3, words.length);
  for (let n = limit; n >= 1; n -= 1) {
    const phrase = (fromEnd ? words.slice(-n) : words.slice(0, n)).join(" ");
    const type = resolveType(phrase, diagramType);
    if (!type) continue;
    const labelWords = fromEnd ? words.slice(0, -n) : words.slice(n);
    return {
      type,
      label: labelWords.length ? title(labelWords.join(" ")) : TYPE_LABELS[type] || title(phrase),
    };
  }
  return null;
}

export function parseChatCommand(raw, diagramType) {
  const text = sanitize(raw);
  if (!text) return { ok: false, error: "Empty command." };
  const lower = text.toLowerCase();
  const family = familyOf(diagramType);

  if (/^(undo|redo)$/.test(lower)) {
    return { ok: true, meta: { history: lower } };
  }

  if (/^(help|commands|\?|what can (?:i|you) (?:do|say))$/.test(lower)) {
    return { ok: true, help: true, message: helpText(diagramType) };
  }

  if (/^(?:list|show|available) (?:the )?shapes$/.test(lower)) {
    return { ok: true, help: true, message: shapeListText(diagramType) };
  }
    // Set or clear relationship multiplicity.
  let m = lower.match(
    /^set multiplicity between (.+?) and (.+?) to (1|0\.\.1|0\.\.\*|1\.\.\*|\*|n|m):(1|0\.\.1|0\.\.\*|1\.\.\*|\*|n|m)$/
  );
  if (m) {
    if (!["er", "uml"].includes(family)) {
      return { ok: false, error: "Multiplicity is available only for ER and UML diagrams." };
    }
    return cmd(ACTIONS.SET_MULTIPLICITY, {
      source: title(m[1]),
      target: title(m[2]),
      sourceMultiplicity: m[3].toUpperCase(),
      targetMultiplicity: m[4].toUpperCase(),
    });
  }

  m = lower.match(/^clear multiplicity between (.+?) and (.+)$/);
  if (m) {
    if (!["er", "uml"].includes(family)) {
      return { ok: false, error: "Multiplicity is available only for ER and UML diagrams." };
    }
    return cmd(ACTIONS.SET_MULTIPLICITY, {
      source: title(m[1]),
      target: title(m[2]),
      sourceMultiplicity: "",
      targetMultiplicity: "",
    });
  }

  m = lower.match(
    /^(?:add|create|make) (?:an? |the )?(?:new )?relationship (?:between|from) (.+?) (?:and|to) (.+)$/
  );
  if (m) {
    return cmd(ACTIONS.ADD_RELATIONSHIP, {
      type: "relationship",
      source: title(m[1]),
      target: title(m[2]),
    });
  }

  m = lower.match(/^(?:relate|associate) (.+?) (?:to|with|and) (.+)$/);
  if (m) {
    return cmd(ACTIONS.ADD_RELATIONSHIP, {
      type: "relationship",
      source: title(m[1]),
      target: title(m[2]),
    });
  }

  // Attribute commands come before the generic add: "add Name attribute to
  // Student" is a compartment edit, not a new shape.
  m = lower.match(/^add (?:an? )?(.+?) (?:as an? )?attribute (?:to|on) (.+)$/);
  if (m) return cmd(ACTIONS.ADD_ATTRIBUTE, { attribute: title(m[1]), label: title(m[2]) });

  m = lower.match(/^add (?:an? |the )?(.+)$/);
  if (m) {
    const rest = m[1].trim().replace(/^(?:new|another)\s+/, "");
    const words = rest.split(/\s+/).filter(Boolean);
    const found =
      typeFromWords(words, diagramType, true) || typeFromWords(words, diagramType, false);
    if (found) return cmd(ACTIONS.ADD_NODE, found);
    return cmd(ACTIONS.ADD_NODE, {
      type: FAMILY_DEFAULTS[family] || "rectangle",
      label: title(rest),
    });
  }

  m = lower.match(/^(?:delete|remove) (.+?) from (.+)$/);
  if (m) return cmd(ACTIONS.DELETE_ATTRIBUTE, { attribute: title(m[1]), label: title(m[2]) });

  m = lower.match(/^(?:delete|remove) (?:the |a |an )?(.+)$/);
  if (m) {
    const type = resolveType(m[1], diagramType);
    if (type) return cmd(ACTIONS.DELETE_BY_TYPE, { type });
    return cmd(ACTIONS.DELETE_NODE, { label: title(m[1]) });
  }

  m = lower.match(/^rename (.+) to (.+)$/);
  if (m) return cmd(ACTIONS.EDIT_TEXT, { from: title(m[1]), to: title(m[2]) });

  m = lower.match(/^(?:connect|link|join) (.+) to (.+)$/);
  if (m) return cmd(ACTIONS.CONNECT, { source: title(m[1]), target: title(m[2]) });

  m = lower.match(/^(?:disconnect|unlink) (.+) from (.+)$/);
  if (m) return cmd(ACTIONS.DISCONNECT, { source: title(m[1]), target: title(m[2]) });

  m = lower.match(/^move (.+) (left|right|up|down|above|below)(?: (.+))?$/);
  if (m) {
    const dir = m[2];
    const other = m[3] ? title(m[3].replace(/^(of|to|from)\s+/, "")) : null;
    const delta = {
      left: { x: -80, y: 0 },
      right: { x: 80, y: 0 },
      up: { x: 0, y: -80 },
      down: { x: 0, y: 80 },
      above: { x: 0, y: -140 },
      below: { x: 0, y: 140 },
    }[dir];
    return cmd(ACTIONS.MOVE_NODE, { label: title(m[1]), delta, relativeTo: other, direction: dir });
  }

  m = lower.match(/^resize (.+)$/);
  if (m) return cmd(ACTIONS.RESIZE_NODE, { label: title(m[1]), scale: 1.25 });

  m = lower.match(/^change (.+) (?:to|into) (?:an? )?([a-z ]+)$/);
  if (m && !lower.includes("colou")) {
    const type = resolveType(m[2], diagramType);
    if (type) return cmd(ACTIONS.CHANGE_TYPE, { label: title(m[1]), type });
  }

  m = lower.match(/^change (.+) colou?r(?: to ([a-z]+))?$/);
  if (m) {
    const color = COLORS[m[2] || "blue"] || COLORS.blue;
    return cmd(ACTIONS.RECOLOR, { label: title(m[1]), fill: color });
  }

  if (lower === "group" || lower === "group selection") return cmd(ACTIONS.GROUP, {});
  if (lower === "ungroup") return cmd(ACTIONS.UNGROUP, {});

  return {
    ok: false,
    error: `Unrecognized command: "${text}". Type help for examples${
      family ? ` in ${FAMILY_LABELS[family]} diagrams` : ""
    }.`,
  };
}

/** Help examples for the diagram the user is actually drawing. */
export function helpText(diagramType) {
  const family = familyOf(diagramType);
  const examples = family ? FAMILY_HELP[family] : GENERAL_HELP;
  const heading = family ? `Commands for ${FAMILY_LABELS[family]} diagrams` : "Commands";
  return `${heading}: ${examples.join(" | ")} | List shapes`;
}

/** The active notation's own shapes, then the general shapes every family has. */
export function shapeListText(diagramType) {
  const family = familyOf(diagramType);
  const general = catalogItems(null).map((item) => item.label);
  if (!family) return `Shapes: ${general.join(", ")}.`;
  const own = catalogItems(family).map((item) => item.label);
  return `${FAMILY_LABELS[family]} shapes: ${own.join(", ")}. General: ${general.join(", ")}.`;
}

/** First thing the assistant says, for the diagram that is open. */
export function chatbotGreeting(diagramType) {
  const family = familyOf(diagramType);
  if (!family) {
    return "Rule-based assistant. Try: Add rectangle, Change rectangle color to blue. Type help for examples.";
  }
  const examples = FAMILY_HELP[family].slice(0, 3).join(", ");
  return `${FAMILY_LABELS[family]} assistant. Try: ${examples}. Type help for the full list.`;
}

function cmd(action, payload) {
  return { ok: true, command: { action, payload } };
}

function title(value) {
  return String(value || "")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export { COLORS };
