/**
 * Layered layout for imported graphs.
 *
 * Imported declarations carry no coordinates, so they are placed by dependency
 * depth: every shape sits one row below the shapes that point at it, and rows
 * never share a box. The result is deterministic and overlap-free by
 * construction, which is all an import needs.
 */

import { measureNode } from "../canvas/autosize.js";

export const LAYOUT_GAP_X = 96;
export const LAYOUT_GAP_Y = 72;
export const LAYOUT_ORIGIN = { x: 120, y: 120 };

function sizeOf(node) {
  const measured = measureNode(node);
  return measured || node.size || { width: 160, height: 72 };
}

/** Distance from the top of the graph, computed with a cycle-safe DFS. */
function depths(nodes, edges) {
  const ids = new Set(nodes.map((node) => node.id));
  const parents = new Map(nodes.map((node) => [node.id, []]));
  for (const edge of edges) {
    if (ids.has(edge.source) && ids.has(edge.target)) parents.get(edge.target).push(edge.source);
  }

  const depth = new Map();
  const visiting = new Set();
  const depthOf = (id) => {
    if (depth.has(id)) return depth.get(id);
    if (visiting.has(id)) return 0; // a cycle must not deepen the row forever
    visiting.add(id);
    let level = 0;
    for (const parent of parents.get(id) || []) level = Math.max(level, depthOf(parent) + 1);
    visiting.delete(id);
    depth.set(id, level);
    return level;
  };
  for (const node of nodes) depthOf(node.id);
  return depth;
}

/**
 * Give every node a size and a position. Nodes keep their order within a row,
 * rows are centred against the widest one, and nothing overlaps.
 */
export function layoutLayered(nodes, edges, options = {}) {
  const gapX = options.gapX ?? LAYOUT_GAP_X;
  const gapY = options.gapY ?? LAYOUT_GAP_Y;
  const origin = options.origin ?? LAYOUT_ORIGIN;

  const depth = depths(nodes, edges);
  const rows = [];
  for (const node of nodes) {
    const level = depth.get(node.id) || 0;
    (rows[level] ||= []).push(node);
  }

  const sized = new Map(nodes.map((node) => [node.id, sizeOf(node)]));
  const rowWidths = rows.map(
    (row) =>
      (row || []).reduce((sum, node) => sum + sized.get(node.id).width, 0) +
      gapX * Math.max(0, (row?.length || 0) - 1)
  );
  const widest = Math.max(0, ...rowWidths);

  const placed = new Map();
  let cursorY = origin.y;
  rows.forEach((row, level) => {
    if (!row?.length) return;
    const rowHeight = Math.max(...row.map((node) => sized.get(node.id).height));
    let cursorX = origin.x + Math.round((widest - rowWidths[level]) / 2);
    for (const node of row) {
      const size = sized.get(node.id);
      placed.set(node.id, {
        position: { x: cursorX, y: cursorY + Math.round((rowHeight - size.height) / 2) },
        size,
      });
      cursorX += size.width + gapX;
    }
    cursorY += rowHeight + gapY;
  });

  return nodes.map((node) => {
    const spot = placed.get(node.id);
    if (!spot) return node;
    return { ...node, position: spot.position, size: spot.size, autoSize: true };
  });
}
