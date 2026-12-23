import type { CompanyMemoryInsights, CompanyMemoryItem, CompanyMemoryMapEdge, CompanyMemoryMapNode, CompanyMemorySpace } from "@paperclipai/shared";

export const INSIGHT_DAYS = 30;
const MAX_TOPICS = 60;
const RECENT = 6;
const DAY = 86_400_000;
/** Names Hindsight pulls out of nearly every sentence. They say nothing about the subject. */
const NOISE = new Set(["user", "assistant", "i", "me", "it", "they", "this", "outstanding"]);

export interface InsightSource {
  space: CompanyMemorySpace;
  memories: { item: CompanyMemoryItem; topics: string[] }[];
  documents: { id: string; name: string }[];
}

export function splitTopics(entities: string | null | undefined): string[] {
  const seen = new Map<string, string>();
  for (const raw of (entities ?? "").split(",")) {
    const name = raw.trim();
    const key = name.toLowerCase();
    if (name.length > 1 && name !== "None" && !NOISE.has(key) && !seen.has(key)) seen.set(key, name);
  }
  return [...seen.values()];
}

/** Turns what each space holds into the page's charts and map. Pure, so it is easy to test. */
export function buildMemoryInsights(sources: readonly InsightSource[], now = new Date()): CompanyMemoryInsights {
  const memories = sources.flatMap((source) => source.memories.map((memory) => ({ ...memory, spaceId: source.space.id })));
  const today = Date.parse(now.toISOString().slice(0, 10));
  const days = Array.from({ length: INSIGHT_DAYS }, (_, index) => ({
    date: new Date(today - (INSIGHT_DAYS - 1 - index) * DAY).toISOString().slice(0, 10), memories: 0 }));
  const byDate = new Map(days.map((day) => [day.date, day]));
  const topics = new Map<string, { name: string; count: number; spaces: Map<string, number> }>();
  for (const { item, topics: names, spaceId } of memories) {
    const day = byDate.get(item.savedAt?.slice(0, 10) ?? "");
    if (day) day.memories += 1;
    for (const name of names) {
      const key = name.toLowerCase();
      const topic = topics.get(key) ?? { name, count: 0, spaces: new Map<string, number>() };
      topic.count += 1;
      topic.spaces.set(spaceId, (topic.spaces.get(spaceId) ?? 0) + 1);
      topics.set(key, topic);
    }
  }
  const top = [...topics].sort(([a, left], [b, right]) => right.spaces.size - left.spaces.size || right.count - left.count || a.localeCompare(b)).slice(0, MAX_TOPICS);
  const nodes: CompanyMemoryMapNode[] = [];
  const edges: CompanyMemoryMapEdge[] = [];
  for (const { space, memories: own, documents } of sources) {
    if (own.length === 0 && documents.length === 0) continue;
    nodes.push({ id: space.id, kind: space.kind, label: space.name, size: own.length || documents.length, spaceId: space.id });
    for (const document of documents) {
      const id = `document:${space.id}:${document.id}`;
      nodes.push({ id, kind: "document", label: document.name, size: 1, spaceId: space.id });
      edges.push({ from: space.id, to: id, weight: 1 });
    }
  }
  for (const [key, topic] of top) {
    const id = `topic:${key}`;
    nodes.push({ id, kind: "topic", label: topic.name, size: topic.count, spaceId: null });
    for (const [spaceId, weight] of topic.spaces) edges.push({ from: spaceId, to: id, weight });
  }
  return {
    days,
    recent: memories.map(({ item }) => item).sort((a, b) => (b.savedAt ?? "").localeCompare(a.savedAt ?? "")).slice(0, RECENT),
    topics: [...topics.values()].map(({ name, count, spaces }) => ({ name, count, spaces: spaces.size }))
      .sort((a, b) => b.count - a.count || b.spaces - a.spaces || a.name.localeCompare(b.name)).slice(0, 12),
    map: { nodes, edges, hiddenTopics: topics.size - top.length },
  };
}
