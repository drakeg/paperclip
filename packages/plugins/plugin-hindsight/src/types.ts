export type MemorySpaceKind = "company" | "agent" | "project" | "knowledge";

/** One place memories live. `id` is `company`, `agent:<id>`, `project:<id>` or `knowledge:<name>`. */
export interface MemorySpace {
  id: string;
  kind: MemorySpaceKind;
  name: string;
  /** Memories, or documents for a knowledge space. */
  count: number;
  /** Indexed passages, when reported by the knowledge provider. */
  passageCount?: number;
  lastSavedAt: string | null;
}

export interface MemoryOverview {
  /** False until the Hindsight address is set. */
  configured: boolean;
  /** False when the memory service does not answer. */
  available: boolean;
  /** Address of the memory service's own console, when one is set. */
  consoleUrl: string | null;
  spaces: MemorySpace[];
}

export interface MemoryItem {
  id: string;
  spaceId: string;
  spaceName: string;
  kind: "memory" | "document";
  text: string;
  savedAt: string | null;
}

export interface MemoryPage {
  items: MemoryItem[];
  total: number;
}

export interface MemoryMapNode {
  id: string;
  kind: MemorySpaceKind | "topic" | "document";
  label: string;
  /** Memories behind the node. */
  size: number;
  /** The space to open for a space or document node. */
  spaceId: string | null;
}

export interface MemoryMapEdge {
  from: string;
  to: string;
  weight: number;
}

export interface MemoryInsights {
  /** Memories saved per day, oldest first, with empty days. */
  days: { date: string; memories: number }[];
  recent: MemoryItem[];
  topics: { name: string; count: number; spaces: number }[];
  map: { nodes: MemoryMapNode[]; edges: MemoryMapEdge[]; hiddenTopics: number };
}
