import { describe, expect, it } from "vitest";
import { buildMemoryInsights, INSIGHT_DAYS, splitTopics, type InsightSource } from "./company-memory-insights.js";

const source = (id: string, dates: string[], topics: string[]): InsightSource => ({
  space: { id, kind: "agent", name: id, count: dates.length, lastSavedAt: null }, documents: [],
  memories: dates.map((savedAt, index) => ({ topics, item: { id: `${id}-${index}`, spaceId: id, spaceName: id, kind: "memory", text: "t", savedAt } })),
});

describe("memory insights", () => {
  it("drops repeated and empty topic names", () => {
    expect(splitTopics("FilmCraft, filmcraft, user, , None, CI")).toEqual(["FilmCraft", "CI"]);
    expect(splitTopics(null)).toEqual([]);
  });
  it("counts each day once and ignores older memories", () => {
    const { days } = buildMemoryInsights([source("a", ["2026-12-22T05:00:00Z", "2026-12-22T09:00:00Z", "2026-01-01T00:00:00Z"], [])], new Date("2026-12-22T23:00:00Z"));
    expect(days).toHaveLength(INSIGHT_DAYS);
    expect(days.at(-1)).toEqual({ date: "2026-12-22", memories: 2 });
    expect(days.reduce((sum, day) => sum + day.memories, 0)).toBe(2);
  });
  it("keeps shared topics when the map is full and says how many are hidden", () => {
    const many = source("a", ["2026-12-22T05:00:00Z"], Array.from({ length: 80 }, (_, index) => `topic ${index}`));
    const { map } = buildMemoryInsights([many, source("b", ["2026-12-22T05:00:00Z"], ["topic 79"])]);
    expect(map.nodes.filter((node) => node.kind === "topic")).toHaveLength(60);
    expect(map.nodes.some((node) => node.id === "topic:topic 79")).toBe(true);
    expect(map.hiddenTopics).toBe(20);
  });
});
