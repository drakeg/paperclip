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
