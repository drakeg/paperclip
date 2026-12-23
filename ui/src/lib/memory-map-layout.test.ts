import { describe, expect, it } from "vitest";
import type { CompanyMemoryMapNode } from "@paperclipai/shared";
import { layoutMemoryMap, MAP_HEIGHT, MAP_WIDTH, visibleLabels } from "./memory-map-layout";

const node = (id: string, kind: CompanyMemoryMapNode["kind"], size = 1): CompanyMemoryMapNode => ({ id, kind, label: id, size, spaceId: null });
const nodes = [node("bob", "agent", 3), node("priya", "agent", 2), ...Array.from({ length: 40 }, (_, index) => node(`topic ${index}`, "topic"))];
const edges = nodes.slice(2).map(({ id }, index) => ({ from: index % 2 ? "bob" : "priya", to: id, weight: 1 }));

describe("memory map layout", () => {
  it("keeps every node on the canvas and gives the same picture each time", () => {
    const placed = layoutMemoryMap(nodes, edges);
    expect(placed).toEqual(layoutMemoryMap(nodes, edges));
    for (const { x, y } of placed) {
      expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(MAP_WIDTH);
      expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(MAP_HEIGHT);
    }
  });
  it("handles nothing and a single node", () => {
    expect(layoutMemoryMap([], [])).toEqual([]);
    expect(layoutMemoryMap([node("only", "company")], [])[0]).toMatchObject({ x: MAP_WIDTH / 2, y: MAP_HEIGHT / 2 });
  });
  it("always labels spaces", () => {
    const shown = visibleLabels(layoutMemoryMap(nodes, edges));
    expect(shown.has("bob") && shown.has("priya")).toBe(true);
  });
});
