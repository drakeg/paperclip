import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import { agents, companies, projects } from "@paperclipai/db";
import type { CompanyMemoryInsights, CompanyMemoryItem, CompanyMemoryOverview, CompanyMemoryPage, CompanyMemorySpace } from "@paperclipai/shared";
import { HttpError, notFound, unprocessable } from "../errors.js";
import { logger } from "../middleware/logger.js";
import { buildMemoryInsights, splitTopics, type InsightSource } from "./company-memory-insights.js";

/**
 * Paperclip's view of a local Hindsight service. Hindsight has no accounts, so
 * every bank name is built here from ids of this company; callers never pass one.
 */
const PAGE = 50;
const SEARCH_LIMIT = 20;
const SECRET = /bearer\s+\S{8}|api[_ -]?key\s*[:=]|password\s*[:=]|secret\s*[:=]|-----BEGIN |gh[pousr]_|\bsk-[A-Za-z0-9]/i;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

type Bank = { bank_id: string; fact_count?: number; document_count?: number; passage_count?: number; last_write_at?: string | null; last_document_at?: string | null };
type Fact = { id: string; text: string; date?: string | null; mentioned_at?: string | null; scores?: { final?: number } };
type Scope = { space: CompanyMemorySpace; bank: string; exists: boolean };

export type MemoryReader = { kind: "board" } | { kind: "agent"; agentId: string };

export function memoryServiceUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.PAPERCLIP_MEMORY_URL?.trim().replace(/\/+$/, "") || null;
}

/** Only a web address may become a link on the page. */
export function memoryConsoleUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const value = env.PAPERCLIP_MEMORY_CONSOLE_URL?.trim();
  return value && /^https?:\/\//i.test(value) ? value : null;
}

/** People read everything. Agents read shared spaces and their own, not another agent's. */
export function canReadMemorySpace(reader: MemoryReader, spaceId: string): boolean {
  return reader.kind === "board" || !spaceId.startsWith("agent:") || spaceId === `agent:${reader.agentId}`;
}

/** Agents save to their own space or a project. Company-wide memory is for people. */
export function canWriteMemorySpace(reader: MemoryReader, spaceId: string): boolean {
  if (spaceId.startsWith("knowledge:")) return false;
  return reader.kind === "board" || spaceId.startsWith("project:") || spaceId === `agent:${reader.agentId}`;
}

export function companyMemoryService(db: Db, baseUrl: string | null = memoryServiceUrl()) {
  async function call<T>(path: string, init: { method?: string; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
    if (!baseUrl) throw new HttpError(503, "Memory is not set up");
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/v1/default${path}`, {
        method: init.method ?? "GET", redirect: "error", signal: AbortSignal.timeout(init.timeoutMs ?? 10_000),
        ...(init.body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(init.body) }),
      });
    } catch (error) {
      logger.warn({ err: error, path }, "memory service did not answer");
      throw new HttpError(503, "The memory service is not answering");
    }
    if (response.status === 404) throw notFound("Memory not found");
    if (!response.ok) {
      logger.warn({ status: response.status, path }, "memory service refused a request");
      throw new HttpError(502, "The memory service could not do that");
    }
    return await response.json() as T;
  }

  async function scopes(companyId: string): Promise<Scope[]> {
    const [company] = await db.select({ prefix: companies.issuePrefix }).from(companies).where(eq(companies.id, companyId));
    if (!company) throw notFound("Company not found");
    const prefix = company.prefix.toLowerCase();
    const [agentRows, projectRows, { banks }, { banks: libraries }] = await Promise.all([
      db.select({ id: agents.id, name: agents.name, status: agents.status }).from(agents).where(eq(agents.companyId, companyId)),
      db.select({ id: projects.id, name: projects.name, archivedAt: projects.archivedAt }).from(projects).where(eq(projects.companyId, companyId)),
      call<{ banks: Bank[] }>("/banks"),
      call<{ banks: Bank[] }>("/knowledge-banks"),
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
      ...agentRows.filter((row) => row.status !== "terminated").sort(byName)
        .map((row) => scope(`agent:${row.id}`, "agent", row.name, `${prefix}-agent-${row.id}`)),
      ...projectRows.filter((row) => !row.archivedAt).sort(byName)
        .map((row) => scope(`project:${row.id}`, "project", row.name, `${prefix}-project-${row.id}`)),
      ...libraries.filter((bank) => bank.bank_id.startsWith(libraryPrefix)).map((bank): Scope => {
        const slug = bank.bank_id.slice(libraryPrefix.length);
        const name = slug.replaceAll("-", " ");
        return { bank: bank.bank_id, exists: true, space: { id: `knowledge:${slug}`, kind: "knowledge",
          name: name.charAt(0).toUpperCase() + name.slice(1), count: bank.document_count ?? 0, passageCount: bank.passage_count, lastSavedAt: bank.last_document_at ?? null } };
      }).sort((a, b) => byName(a.space, b.space)),
    ];
  }

  async function find(companyId: string, spaceId: string): Promise<Scope> {
    const scope = (await scopes(companyId)).find(({ space }) => space.id === spaceId);
    if (!scope) throw notFound("Memory space not found");
    return scope;
  }

  // Hindsight appends the names and the date it recognised to each fact. The page shows both itself.
  const clean = (text: string) => text.replace(/(?:\s*\|\s*(?:Involving|When):[^|]*)+$/, "").trim();
  const memory = ({ space }: Scope, fact: Fact): CompanyMemoryItem => ({ id: fact.id, spaceId: space.id, spaceName: space.name,
    kind: "memory", text: clean(fact.text), savedAt: fact.mentioned_at ?? fact.date ?? null });

  return {
    async overview(companyId: string, reader: MemoryReader): Promise<CompanyMemoryOverview> {
      if (!baseUrl) return { configured: false, available: false, consoleUrl: null, spaces: [] };
      try {
        const all = await scopes(companyId);
        return { configured: true, available: true, consoleUrl: reader.kind === "board" ? memoryConsoleUrl() : null, spaces: all.map(({ space }) => space).filter(({ id }) => canReadMemorySpace(reader, id)) };
      } catch (error) {
        if (error instanceof HttpError && (error.status === 502 || error.status === 503)) return { configured: true, available: false, consoleUrl: null, spaces: [] };
        throw error;
      }
    },

    /** One read per space that holds something. A space that fails is left out rather than failing the page. */
    async insights(companyId: string, reader: MemoryReader): Promise<CompanyMemoryInsights> {
      const targets = (await scopes(companyId)).filter(({ space, exists }) => exists && space.count > 0 && canReadMemorySpace(reader, space.id));
      const settled = await Promise.allSettled(targets.map(async (scope): Promise<InsightSource> => {
        const bank = encodeURIComponent(scope.bank);
        if (scope.space.kind === "knowledge") {
          const { documents } = await call<{ documents: { document_id: string; filename: string | null }[] }>(`/knowledge-banks/${bank}/documents`);
          return { space: scope.space, memories: [], documents: documents.slice(0, PAGE).map((document) => ({ id: document.document_id, name: document.filename ?? "Untitled document" })) };
        }
        const { items } = await call<{ items: (Fact & { entities?: string | null })[] }>(`/banks/${bank}/memories/list?state=valid&limit=200&offset=0`);
        return { space: scope.space, documents: [], memories: items.map((fact) => ({ item: memory(scope, fact), topics: splitTopics(fact.entities) })) };
      }));
      if (targets.length > 0 && settled.every((result) => result.status === "rejected")) throw new HttpError(503, "The memory service is not answering");
      return buildMemoryInsights(settled.flatMap((result) => result.status === "fulfilled" ? [result.value] : []));
    },

    async list(companyId: string, spaceId: string, offset: number): Promise<CompanyMemoryPage> {
      const scope = await find(companyId, spaceId);
      if (!scope.exists) return { items: [], total: 0 };
      if (scope.space.kind === "knowledge") {
        const { documents } = await call<{ documents: { document_id: string; filename: string | null; updated_at: string | null }[] }>(
          `/knowledge-banks/${encodeURIComponent(scope.bank)}/documents`);
        return { total: documents.length, items: documents.slice(offset, offset + PAGE).map((document) => ({ id: document.document_id,
          spaceId, spaceName: scope.space.name, kind: "document", text: document.filename ?? "Untitled document", savedAt: document.updated_at })) };
      }
      const page = await call<{ items: Fact[]; total: number }>(
        `/banks/${encodeURIComponent(scope.bank)}/memories/list?state=valid&limit=${PAGE}&offset=${offset}`);
      return { items: page.items.map((fact) => memory(scope, fact)), total: page.total };
    },

    async search(companyId: string, reader: MemoryReader, query: string, spaceId?: string): Promise<CompanyMemoryPage> {
      const targets = (await scopes(companyId)).filter(({ space, exists }) =>
        exists && space.count > 0 && canReadMemorySpace(reader, space.id) && (!spaceId || space.id === spaceId));
      const settled = await Promise.allSettled(targets.map(async (scope) => {
        const bank = encodeURIComponent(scope.bank);
        if (scope.space.kind === "knowledge") {
          const { results } = await call<{ results: { document_id: string; index: number; filename: string | null; text: string | null }[] }>(
            `/knowledge-banks/${bank}/search`, { method: "POST", body: { query, budget: "low", max_tokens: 1500 }, timeoutMs: 20_000 });
          return results.slice(0, 3).map((hit, rank) => ({ rank, item: { id: `${hit.document_id}:${hit.index}`, spaceId: scope.space.id,
            spaceName: scope.space.name, kind: "document" as const, text: `${hit.filename ?? "Document"}: ${(hit.text ?? "").slice(0, 600)}`, savedAt: null } }));
        }
        const { results } = await call<{ results: Fact[] }>(`/banks/${bank}/memories/recall`,
          { method: "POST", body: { query, budget: "low", max_tokens: 1200 }, timeoutMs: 20_000 });
        return results.map((fact, rank) => ({ rank, item: memory(scope, fact) }));
      }));
      if (targets.length > 0 && settled.every((result) => result.status === "rejected")) throw new HttpError(503, "The memory service is not answering");
      // Scores are not comparable between spaces, so take the best of each space in turn.
      const items = settled.flatMap((result) => result.status === "fulfilled" ? result.value : [])
        .sort((a, b) => a.rank - b.rank).slice(0, SEARCH_LIMIT).map(({ item }) => item);
      return { items, total: items.length };
    },

    async save(companyId: string, spaceId: string, text: string, source: string): Promise<void> {
      if (SECRET.test(text)) throw unprocessable("This looks like it contains a password or key. Memory is not a safe place for those.");
      const scope = await find(companyId, spaceId);
      const bank = encodeURIComponent(scope.bank);
      if (!scope.exists) {
        await call(`/banks/${bank}`, { method: "PUT", body: { retain_mission: "Verified decisions and lessons. Never store secrets.", enable_observations: false } });
      }
      const documentId = `paperclip-${createHash("sha256").update(text).digest("hex").slice(0, 24)}`;
      await call(`/banks/${bank}/memories`, { method: "POST", body: { async: true, items: [{ content: text, document_id: documentId, context: source }] } });
    },

    /** Marks the memory invalid. Hindsight stops using it but keeps its history. */
    async forget(companyId: string, spaceId: string, itemId: string): Promise<void> {
      const scope = await find(companyId, spaceId);
      if (scope.space.kind === "knowledge" || !scope.exists || !UUID.test(itemId)) throw notFound("Memory not found");
      await call(`/banks/${encodeURIComponent(scope.bank)}/memories/${itemId}`, { method: "PATCH", body: { state: "invalidated", reason: "Removed in Paperclip" } });
    },
  };
}
