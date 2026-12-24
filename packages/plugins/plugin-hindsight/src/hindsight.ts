import { createHash } from "node:crypto";
import { buildMemoryInsights, splitTopics, type InsightSource } from "./insights.js";
import type { MemoryInsights, MemoryItem, MemoryOverview, MemoryPage, MemorySpace } from "./types.js";

const PAGE = 50;
const SEARCH_LIMIT = 20;
const SECRET = /bearer\s+\S{8}|api[_ -]?key\s*[:=]|password\s*[:=]|secret\s*[:=]|-----BEGIN |gh[pousr]_|\bsk-[A-Za-z0-9]/i;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

type Bank = { bank_id: string; fact_count?: number; document_count?: number; passage_count?: number; last_write_at?: string | null; last_document_at?: string | null };
type Fact = { id: string; text: string; date?: string | null; mentioned_at?: string | null };
type Scope = { space: MemorySpace; bank: string; exists: boolean };

export type Reader = { kind: "board" } | { kind: "agent"; agentId: string };
export interface Settings { url: string; consoleUrl: string | null; bankPrefix: string | null; apiKey: string | null }
/** The company's own names and ids. Every bank name is built from these; callers never pass one. */
export interface Roster { prefix: string; agents: { id: string; name: string }[]; projects: { id: string; name: string }[] }

export class HindsightError extends Error {}
export class HindsightUnavailable extends HindsightError {}

/** An http(s) address without credentials in it, or null. */
export function webAddress(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href.replace(/\/+$/, "") : null;
  } catch { return null; }
}

/** People read everything. Agents read shared spaces and their own, not another agent's. */
export function canRead(reader: Reader, spaceId: string): boolean {
  return reader.kind === "board" || !spaceId.startsWith("agent:") || spaceId === `agent:${reader.agentId}`;
}

/** Agents save to their own space or a project. Company-wide memory is for people. */
export function canWrite(reader: Reader, spaceId: string): boolean {
  if (spaceId.startsWith("knowledge:")) return false;
  return reader.kind === "board" || spaceId.startsWith("project:") || spaceId === `agent:${reader.agentId}`;
}

export function hindsight(settings: Settings, roster: Roster, reader: Reader, request: typeof fetch = fetch) {
  async function call<T>(path: string, init: { method?: string; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
    let response: Response;
    try {
      response = await request(`${settings.url}/v1/default${path}`, {
        method: init.method ?? "GET", redirect: "error", signal: AbortSignal.timeout(init.timeoutMs ?? 10_000),
        headers: { ...(init.body === undefined ? {} : { "Content-Type": "application/json" }), ...(settings.apiKey ? { Authorization: `Bearer ${settings.apiKey}` } : {}) },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      });
    } catch { throw new HindsightUnavailable("Hindsight is not answering"); }
    if (response.status === 401 || response.status === 403) throw new HindsightUnavailable("Hindsight refused the API key");
    if (response.status === 404) throw new HindsightError("Memory not found");
    if (!response.ok) throw new HindsightUnavailable(`Hindsight could not do that (${response.status})`);
    return await response.json() as T;
  }

  async function scopes(): Promise<Scope[]> {
    const prefix = (settings.bankPrefix || roster.prefix).toLowerCase();
    const [{ banks }, { banks: libraries }] = await Promise.all([
      call<{ banks: Bank[] }>("/banks"),
      // Older Hindsight versions have no document collections.
      call<{ banks: Bank[] }>("/knowledge-banks").catch((error: unknown) => {
        if (error instanceof HindsightUnavailable) throw error;
        return { banks: [] as Bank[] };
      }),
    ]);
    const byId = new Map(banks.map((bank) => [bank.bank_id, bank]));
    const scope = (id: string, kind: "company" | "agent" | "project", name: string, bank: string): Scope => {
      const found = byId.get(bank);
      return { bank, exists: !!found, space: { id, kind, name, count: found?.fact_count ?? 0, lastSavedAt: found?.last_write_at ?? null } };
    };
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
    const libraryPrefix = `${prefix}-knowledge-`;
    return [
      scope("company", "company", "Whole company", `${prefix}-company`),
      ...[...roster.agents].sort(byName).map((row) => scope(`agent:${row.id}`, "agent", row.name, `${prefix}-agent-${row.id}`)),
      ...[...roster.projects].sort(byName).map((row) => scope(`project:${row.id}`, "project", row.name, `${prefix}-project-${row.id}`)),
      ...libraries.filter((bank) => bank.bank_id.startsWith(libraryPrefix)).map((bank): Scope => {
        const slug = bank.bank_id.slice(libraryPrefix.length);
        const name = slug.replaceAll("-", " ");
        return { bank: bank.bank_id, exists: true, space: { id: `knowledge:${slug}`, kind: "knowledge", name: name.charAt(0).toUpperCase() + name.slice(1),
          count: bank.document_count ?? 0, passageCount: bank.passage_count, lastSavedAt: bank.last_document_at ?? null } };
      }).sort((a, b) => byName(a.space, b.space)),
    ];
  }

  const visible = async () => (await scopes()).filter(({ space }) => canRead(reader, space.id));
  async function find(spaceId: string): Promise<Scope> {
    const scope = (await visible()).find(({ space }) => space.id === spaceId);
    if (!scope) throw new HindsightError("Memory space not found");
    return scope;
  }
  /** One failed space is left out; the call fails only when every space does. */
  function settledValues<T>(results: PromiseSettledResult<T>[]): T[] {
    const failed = results.find((result) => result.status === "rejected");
    if (failed && results.every((result) => result.status === "rejected")) throw failed.reason;
    return results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
  }

  // Hindsight appends the names and the date it recognised to each fact. The page shows both itself.
  const clean = (text: string) => text.replace(/(?:\s*\|\s*(?:Involving|When):[^|]*)+$/, "").trim();
  const memory = ({ space }: Scope, fact: Fact): MemoryItem => ({ id: fact.id, spaceId: space.id, spaceName: space.name,
    kind: "memory", text: clean(fact.text), savedAt: fact.mentioned_at ?? fact.date ?? null });

  return {
    async overview(): Promise<MemoryOverview> {
      return { configured: true, available: true, consoleUrl: reader.kind === "board" ? settings.consoleUrl : null, spaces: (await visible()).map(({ space }) => space) };
    },

    async insights(): Promise<MemoryInsights> {
      const targets = (await visible()).filter(({ space, exists }) => exists && space.count > 0);
      return buildMemoryInsights(settledValues(await Promise.allSettled(targets.map(async (scope): Promise<InsightSource> => {
        const bank = encodeURIComponent(scope.bank);
        if (scope.space.kind === "knowledge") {
          const { documents } = await call<{ documents: { document_id: string; filename: string | null }[] }>(`/knowledge-banks/${bank}/documents`);
          return { space: scope.space, memories: [], documents: documents.slice(0, PAGE).map((document) => ({ id: document.document_id, name: document.filename ?? "Untitled document" })) };
        }
        const { items } = await call<{ items: (Fact & { entities?: string | null })[] }>(`/banks/${bank}/memories/list?state=valid&limit=200&offset=0`);
        return { space: scope.space, documents: [], memories: items.map((fact) => ({ item: memory(scope, fact), topics: splitTopics(fact.entities) })) };
      }))));
    },

    async list(spaceId: string, offset: number): Promise<MemoryPage> {
      const scope = await find(spaceId);
      if (!scope.exists) return { items: [], total: 0 };
      const bank = encodeURIComponent(scope.bank);
      if (scope.space.kind === "knowledge") {
        const { documents } = await call<{ documents: { document_id: string; filename: string | null; updated_at: string | null }[] }>(`/knowledge-banks/${bank}/documents`);
        return { total: documents.length, items: documents.slice(offset, offset + PAGE).map((document) => ({ id: document.document_id,
          spaceId, spaceName: scope.space.name, kind: "document", text: document.filename ?? "Untitled document", savedAt: document.updated_at })) };
      }
      const page = await call<{ items: Fact[]; total: number }>(`/banks/${bank}/memories/list?state=valid&limit=${PAGE}&offset=${offset}`);
      return { items: page.items.map((fact) => memory(scope, fact)), total: page.total };
    },

    async search(query: string): Promise<MemoryPage> {
      const targets = (await visible()).filter(({ space, exists }) => exists && space.count > 0);
      const found = settledValues(await Promise.allSettled(targets.map(async (scope): Promise<{ rank: number; item: MemoryItem }[]> => {
        const bank = encodeURIComponent(scope.bank);
        if (scope.space.kind === "knowledge") {
          const { results } = await call<{ results: { document_id: string; index: number; filename: string | null; text: string | null }[] }>(
            `/knowledge-banks/${bank}/search`, { method: "POST", body: { query, budget: "low", max_tokens: 1500 }, timeoutMs: 20_000 });
          return results.slice(0, 3).map((hit, rank) => ({ rank, item: { id: `${hit.document_id}:${hit.index}`, spaceId: scope.space.id,
            spaceName: scope.space.name, kind: "document", text: `${hit.filename ?? "Document"}: ${(hit.text ?? "").slice(0, 600)}`, savedAt: null } }));
        }
        const { results } = await call<{ results: Fact[] }>(`/banks/${bank}/memories/recall`,
          { method: "POST", body: { query, budget: "low", max_tokens: 1200 }, timeoutMs: 20_000 });
        return results.map((fact, rank) => ({ rank, item: memory(scope, fact) }));
      })));
      // Scores are not comparable between spaces, so take the best of each space in turn.
      const items = found.flat().sort((a, b) => a.rank - b.rank).slice(0, SEARCH_LIMIT).map(({ item }) => item);
      return { items, total: items.length };
    },

    async save(spaceId: string, text: string, source: string): Promise<void> {
      if (text.length < 3 || text.length > 3000) throw new HindsightError("A memory is 3 to 3,000 characters long");
      if (SECRET.test(text)) throw new HindsightError("This looks like it contains a password or key. Memory is not a safe place for those.");
      if (!canWrite(reader, spaceId)) throw new HindsightError("You can't save memories here");
      const scope = await find(spaceId);
      const bank = encodeURIComponent(scope.bank);
      if (!scope.exists) await call(`/banks/${bank}`, { method: "PUT", body: { retain_mission: "Verified decisions and lessons. Never store secrets.", enable_observations: false } });
      const documentId = `paperclip-${createHash("sha256").update(text).digest("hex").slice(0, 24)}`;
      await call(`/banks/${bank}/memories`, { method: "POST", body: { async: true, items: [{ content: text, document_id: documentId, context: source }] } });
    },

    /** Marks the memory invalid. Hindsight stops using it but keeps its history. */
    async forget(spaceId: string, itemId: string): Promise<void> {
      if (reader.kind !== "board") throw new HindsightError("Only a person can forget a memory");
      const scope = await find(spaceId);
      if (scope.space.kind === "knowledge" || !scope.exists || !UUID.test(itemId)) throw new HindsightError("Memory not found");
      await call(`/banks/${encodeURIComponent(scope.bank)}/memories/${itemId}`, { method: "PATCH", body: { state: "invalidated", reason: "Removed in Paperclip" } });
    },
  };
}
