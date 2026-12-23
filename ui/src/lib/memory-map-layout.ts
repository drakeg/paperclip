import type { CompanyMemoryMapEdge, CompanyMemoryMapNode } from "@paperclipai/shared";

export const MAP_WIDTH = 1000;
export const MAP_HEIGHT = 620;
/** Room at the sides for the longest space name, which is centred under its circle. */
const PAD_X = 96;
const PAD_Y = 44;

export interface PlacedNode extends CompanyMemoryMapNode { x: number; y: number; r: number }

export function nodeRadius(node: Pick<CompanyMemoryMapNode, "kind" | "size">): number {
  if (node.kind === "topic") return Math.min(11, 4 + Math.sqrt(node.size) * 2);
  if (node.kind === "document") return 6;
  return Math.min(28, 13 + Math.sqrt(node.size) * 3);
}

/** A small spring layout. The same data always gives the same picture, so the map doesn't jump on refresh. */
export function layoutMemoryMap(nodes: readonly CompanyMemoryMapNode[], edges: readonly CompanyMemoryMapEdge[], steps = 320): PlacedNode[] {
  const placed = nodes.map((node, index) => {
    // Sunflower order spreads the start evenly without random numbers.
    const angle = index * 2.399963;
    const distance = 18 * Math.sqrt(index + 1);
    return { ...node, r: nodeRadius(node), x: Math.cos(angle) * distance, y: Math.sin(angle) * distance, dx: 0, dy: 0 };
  });
  const at = new Map(placed.map((node) => [node.id, node]));
  const links = edges.flatMap((edge) => {
    const from = at.get(edge.from), to = at.get(edge.to);
    return from && to ? [{ from, to }] : [];
  });
  for (let step = 0; step < steps; step += 1) {
    const cooling = 1 - step / steps;
    for (let i = 0; i < placed.length; i += 1) {
      const a = placed[i]!;
      for (let j = i + 1; j < placed.length; j += 1) {
        const b = placed[j]!;
        const x = a.x - b.x || 0.01, y = a.y - b.y || 0.01;
        const squared = Math.max(x * x + y * y, 25);
        const push = (900 + 40 * (a.r + b.r)) / squared;
        a.dx += x * push * 0.05; a.dy += y * push * 0.05;
        b.dx -= x * push * 0.05; b.dy -= y * push * 0.05;
      }
      a.dx -= a.x * 0.006; a.dy -= a.y * 0.012;
    }
    for (const { from, to } of links) {
      const x = to.x - from.x, y = to.y - from.y;
      const length = Math.hypot(x, y) || 1;
      const pull = (length - 62 - from.r - to.r) * 0.035;
      from.dx += x / length * pull; from.dy += y / length * pull;
      to.dx -= x / length * pull; to.dy -= y / length * pull;
    }
    for (const node of placed) {
      const speed = Math.hypot(node.dx, node.dy) || 1;
      const move = Math.min(speed, 14 * cooling + 0.5);
      node.x += node.dx / speed * move; node.y += node.dy / speed * move;
      node.dx *= 0.5; node.dy *= 0.5;
    }
  }
  if (placed.length === 0) return [];
  const xs = placed.map(({ x }) => x), ys = placed.map(({ y }) => y);
  const left = Math.min(...xs), top = Math.min(...ys);
  const scaleX = (MAP_WIDTH - PAD_X * 2) / Math.max(1, Math.max(...xs) - left);
  const scaleY = (MAP_HEIGHT - PAD_Y * 2) / Math.max(1, Math.max(...ys) - top);
  // Stretch a little to use a wide area, but never so far that the shape misleads.
  const sx = Math.min(scaleX, scaleY * 1.5, 2.4), sy = Math.min(scaleY, scaleX * 1.5, 2.4);
  const offsetX = (MAP_WIDTH - (Math.max(...xs) - left) * sx) / 2, offsetY = (MAP_HEIGHT - (Math.max(...ys) - top) * sy) / 2;
  return placed.map(({ dx: _dx, dy: _dy, ...node }) => ({ ...node, x: (node.x - left) * sx + offsetX, y: (node.y - top) * sy + offsetY }));
}

export function shortLabel(label: string): string {
  return label.length > 24 ? `${label.slice(0, 23)}…` : label;
}

/** Labels that fit without covering each other. Spaces first, then the most mentioned topics. */
export function visibleLabels(nodes: readonly PlacedNode[]): Set<string> {
  const rank = (node: PlacedNode) => (node.kind === "topic" ? 1 : node.kind === "document" ? 2 : 0);
  const boxes: { left: number; right: number; top: number; bottom: number }[] = [];
  const shown = new Set<string>();
  for (const node of [...nodes].sort((a, b) => rank(a) - rank(b) || b.size - a.size)) {
    const half = shortLabel(node.label).length * (rank(node) === 0 ? 4.2 : 3.4);
    const box = { left: node.x - half, right: node.x + half, top: node.y + node.r + 2, bottom: node.y + node.r + 18 };
    const covers = boxes.some((other) => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top)
      || nodes.some((other) => other !== node && box.left < other.x + other.r && box.right > other.x - other.r && box.top < other.y + other.r && box.bottom > other.y - other.r);
    if (rank(node) > 0 && (covers || box.left < 0 || box.right > MAP_WIDTH)) continue;
    boxes.push(box);
    shown.add(node.id);
  }
  return shown;
}
