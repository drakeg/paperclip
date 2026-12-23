export type CompanyMemorySpaceKind = "company" | "agent" | "project" | "knowledge";

/** One place memories live. `id` is `company`, `agent:<id>`, `project:<id>` or `knowledge:<name>`. */
export interface CompanyMemorySpace {
  id: string;
  kind: CompanyMemorySpaceKind;
  name: string;
  /** Memories, or documents for a knowledge space. */
  count: number;
  /** Indexed passages, when reported by the knowledge provider. */
  passageCount?: number;
  lastSavedAt: string | null;
}

export interface CompanyMemoryOverview {
  /** False until an instance admin sets PAPERCLIP_MEMORY_URL. */
  configured: boolean;
  /** False when the memory service does not answer. */
  available: boolean;
  /** Address of the memory service's own console, when an admin set PAPERCLIP_MEMORY_CONSOLE_URL. */
  consoleUrl: string | null;
  spaces: CompanyMemorySpace[];
}

export interface CompanyMemoryItem {
  id: string;
  spaceId: string;
  spaceName: string;
  kind: "memory" | "document";
  text: string;
  savedAt: string | null;
}

export interface CompanyMemoryPage {
  items: CompanyMemoryItem[];
  total: number;
}

export interface CompanyMemoryMapNode {
  id: string;
  kind: CompanyMemorySpaceKind | "topic" | "document";
  label: string;
  /** Memories behind the node. */
  size: number;
  /** The space to open for a space or document node. */
  spaceId: string | null;
}

export interface CompanyMemoryMapEdge {
  from: string;
  to: string;
  weight: number;
}

export interface CompanyMemoryInsights {
  /** Memories saved per day, oldest first, with empty days. */
  days: { date: string; memories: number }[];
  recent: CompanyMemoryItem[];
  topics: { name: string; count: number; spaces: number }[];
  map: { nodes: CompanyMemoryMapNode[]; edges: CompanyMemoryMapEdge[]; hiddenTopics: number };
}
