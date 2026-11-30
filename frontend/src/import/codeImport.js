/**
 * One entry point for pasted/typed diagram code.
 *
 * Two formats are accepted:
 *  - draw.io / diagrams.net XML (`<mxfile>` or `<mxGraphModel>`), read by the
 *    existing converter. The notation is not in the file, so the chosen family
 *    (or the active page's family) decides the vocabulary.
 *  - PlantUML, read by `plantuml.js`. PlantUML states its own notation through
 *    the constructs it uses, so that family wins.
 */

import {
  MAX_XML_LENGTH,
  buildImportedDiagram,
  isSupportedDiagramXml,
  parseDrawioXml,
} from "./drawioXml.js";
import { looksLikeErSchemaXml, parseErSchemaXml } from "./erXml.js";
import { looksLikePlantUml, parsePlantUml } from "./plantuml.js";

export class CodeImportError extends Error {
  constructor(message, details = []) {
    super(message);
    this.name = "CodeImportError";
    this.details = details;
  }
}

/** "xml", "erxml", "plantuml", or "" while the text is still ambiguous. */
export function detectCodeFormat(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return "";
  if (isSupportedDiagramXml(trimmed)) return "xml";
  if (looksLikeErSchemaXml(trimmed)) return "erxml";
  if (looksLikePlantUml(trimmed)) return "plantuml";
  return "";
}

function totals(pages) {
  return pages.reduce(
    (sum, page) => ({
      shapes: sum.shapes + page.stats.shapes,
      connectors: sum.connectors + page.stats.connectors,
    }),
    { shapes: 0, connectors: 0 }
  );
}

/**
 * Read pasted code into pages of canonical diagrams.
 * Throws CodeImportError with a user-facing message.
 */
export async function parseCodeText(text, { family = "auto", currentFamily = "flowchart" } = {}) {
  const trimmed = String(text || "").trim();
  if (!trimmed) throw new CodeImportError("Paste some PlantUML or diagram XML first.");
  if (trimmed.length > MAX_XML_LENGTH) {
    throw new CodeImportError("That code is too large to import (limit 8 MB).");
  }

  if (isSupportedDiagramXml(trimmed)) {
    const target = family && family !== "auto" ? family : currentFamily || "flowchart";
    const parsed = await parseDrawioXml(trimmed);
    const pages = parsed.pages.map((page, index) => {
      const built = buildImportedDiagram(page, target);
      return {
        name: page.name || `Imported page ${index + 1}`,
        diagram: built.diagram,
        stats: built.stats,
        warnings: built.warnings,
      };
    });
    const counts = totals(pages);
    if (!counts.shapes && !counts.connectors) {
      throw new CodeImportError("No shapes or connectors could be recognised in that XML.");
    }
    return {
      format: "xml",
      family: target,
      pages,
      warnings: [...new Set([...parsed.warnings, ...pages.flatMap((page) => page.warnings)])],
      stats: counts,
    };
  }

  // An <erDiagram> schema already states its notation, so it is always ER.
  if (looksLikeErSchemaXml(trimmed)) {
    const parsed = parseErSchemaXml(trimmed);
    return {
      format: "erxml",
      family: "er",
      pages: [
        {
          name: parsed.diagram.meta.name || "ER diagram",
          diagram: parsed.diagram,
          stats: parsed.stats,
          warnings: parsed.warnings,
        },
      ],
      warnings: parsed.warnings,
      stats: parsed.stats,
    };
  }

  if (looksLikePlantUml(trimmed)) {
    const parsed = parsePlantUml(trimmed);
    return {
      format: "plantuml",
      family: parsed.family,
      pages: [
        {
          name: parsed.diagram.meta.name || "Imported diagram",
          diagram: parsed.diagram,
          stats: parsed.stats,
          warnings: parsed.warnings,
        },
      ],
      warnings: parsed.warnings,
      stats: parsed.stats,
    };
  }

  throw new CodeImportError(
    "That is not PlantUML (start with @startuml), draw.io XML (<mxfile> or <mxGraphModel>), or an <erDiagram> schema."
  );
}
