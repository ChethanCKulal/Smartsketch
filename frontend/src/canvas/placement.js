/**
 * Free-space placement for shapes created by a command.
 *
 * Chatbot commands name a shape but never a position, so without this every
 * "add Student" would land on the same spot. A new shape goes to its preferred
 * spot when that is free, otherwise beside the existing diagram, otherwise
 * below it, otherwise the first free cell of a grid.
 */

const GRID = 16;
export const DEFAULT_ORIGIN = { x: 120, y: 120 };
export const DEFAULT_GAP = 32;

export function nodeBox(node) {
  return {
    x: Number(node?.position?.x) || 0,
    y: Number(node?.position?.y) || 0,
    width: Number(node?.size?.width) || 0,
    height: Number(node?.size?.height) || 0,
  };
}

/** True when the two boxes are closer than `gap` on both axes. */
export function boxesOverlap(a, b, gap = 0) {
  return (
    a.x < b.x + b.width + gap &&
    b.x < a.x + a.width + gap &&
    a.y < b.y + b.height + gap &&
    b.y < a.y + a.height + gap
  );
}

function snap(position) {
  return {
    x: Math.round(position.x / GRID) * GRID,
    y: Math.round(position.y / GRID) * GRID,
  };
}

/**
 * A position for a shape of `size` that does not overlap any existing shape.
 * Pure and deterministic, so the same diagram and command always agree.
 */
export function findFreePosition(nodes, size, preferred = DEFAULT_ORIGIN, gap = DEFAULT_GAP) {
  const boxes = (nodes || [])
    .filter((node) => node && node.type !== "group")
    .map(nodeBox)
    .filter((box) => box.width > 0 && box.height > 0);

  const fits = (position) => {
    const candidate = { ...position, width: size.width, height: size.height };
    return boxes.every((box) => !boxesOverlap(candidate, box, gap));
  };

  // The preferred spot is used as given so a caller's position is respected;
  // only the fallback candidates are snapped to the grid.
  const start = {
    x: Math.round(Number(preferred?.x ?? DEFAULT_ORIGIN.x)),
    y: Math.round(Number(preferred?.y ?? DEFAULT_ORIGIN.y)),
  };
  if (fits(start)) return start;

  if (boxes.length) {
    // Beside the drawing, level with its top edge.
    const beside = snap({
      x: Math.max(...boxes.map((box) => box.x + box.width)) + gap,
      y: Math.max(DEFAULT_ORIGIN.y, Math.min(...boxes.map((box) => box.y))),
    });
    if (fits(beside)) return beside;

    // Under the drawing, aligned with its left edge.
    const below = snap({
      x: Math.max(DEFAULT_ORIGIN.x, Math.min(...boxes.map((box) => box.x))),
      y: Math.max(...boxes.map((box) => box.y + box.height)) + gap,
    });
    if (fits(below)) return below;
  }

  // Last resort: first free cell of a grid, scanned row by row.
  const stepX = Math.max(200, Math.ceil((size.width + gap) / GRID) * GRID);
  const stepY = Math.max(112, Math.ceil((size.height + gap) / GRID) * GRID);
  for (let row = 0; row < 80; row += 1) {
    for (let col = 0; col < 80; col += 1) {
      const candidate = {
        x: DEFAULT_ORIGIN.x + col * stepX,
        y: DEFAULT_ORIGIN.y + row * stepY,
      };
      if (fits(candidate)) return candidate;
    }
  }
  return start;
}
