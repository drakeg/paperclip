import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { agents, companies, createDb, projects } from "@paperclipai/db";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";
import { errorHandler } from "../middleware/index.js";
import { companyMemoryRoutes } from "../routes/company-memory.js";
import { companyMemoryService, memoryServiceUrl } from "../services/company-memory.js";

const support = await getEmbeddedPostgresTestSupport();
const describeDb = support.supported ? describe : describe.skip;

it("reads the memory address from the environment", () => {
  expect(memoryServiceUrl({})).toBeNull();
  expect(memoryServiceUrl({ PAPERCLIP_MEMORY_URL: " http://memory:8888/ " })).toBe("http://memory:8888");
});

describeDb("company memory", () => {
  let db!: ReturnType<typeof createDb>;
  let tempDb: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>> | null = null;
  let memory!: Server;
  let calls: { method: string; url: string; body: any }[] = [];
  const companyId = randomUUID();
  const bob = randomUUID();
  const priya = randomUUID();
  const project = randomUUID();
  const factId = randomUUID();

  beforeAll(async () => {
    tempDb = await startEmbeddedPostgresTestDatabase("paperclip-memory-");
    db = createDb(tempDb.connectionString);
    await db.insert(companies).values({ id: companyId, name: "Mem Co", issuePrefix: "MEM", requireBoardApprovalForNewAgents: false });
    const agent = (id: string, name: string) => ({ id, companyId, name, role: "engineer", status: "idle", adapterType: "codex_local",
      adapterConfig: {}, runtimeConfig: {}, permissions: {} });
    await db.insert(agents).values([agent(bob, "Bob"), agent(priya, "Priya")]);
    await db.insert(projects).values({ id: project, companyId, name: "FilmCraft" });
    memory = createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk) => { raw += chunk; });
      req.on("end", () => {
        const url = req.url!;
        calls.push({ method: req.method!, url, body: raw ? JSON.parse(raw) : null });
        const send = (value: unknown) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(value)); };
        if (url === "/v1/default/banks") return send({ banks: [
          { bank_id: "mem-company", fact_count: 1 }, { bank_id: `mem-agent-${bob}`, fact_count: 2 }, { bank_id: `mem-agent-${priya}`, fact_count: 1 },
          { bank_id: "other-company", fact_count: 9 }, { bank_id: `mem-agent-${randomUUID()}`, fact_count: 9 }] });
        if (url === "/v1/default/knowledge-banks") return send({ banks: [{ bank_id: "mem-knowledge-video-production", document_count: 2 }, { bank_id: "other-knowledge-x", document_count: 1 }] });
        if (url.includes("/memories/recall")) return send({ results: [{ id: factId, text: `Fact from ${url.split("/")[4]} | Involving: Bob` }] });
        if (url.includes("/memories/list")) return send({ items: [{ id: factId, text: "Ship on Fridays | When: 2026-12-01 | Involving: Bob", entities: "FilmCraft, user, Friday release", date: "2026-12-01T00:00:00Z" }], total: 1 });
        if (url.endsWith("/documents")) return send({ documents: [{ document_id: "d1", filename: "README.md" }] });
        if (url.endsWith("/search")) return send({ results: [{ document_id: "d", index: 1, filename: "README.md", text: "How to render" }] });
        return send({});
      });
    });
    await new Promise<void>((resolve) => memory.listen(0, "127.0.0.1", resolve));
  }, 30_000);

  afterAll(async () => {
    await new Promise((resolve) => memory?.close(resolve));
    await db?.$client.end({ timeout: 1 });
    await tempDb?.cleanup();
  });
  beforeEach(() => { calls = []; });

  function app(actor: Record<string, unknown>, url: string | null = `http://127.0.0.1:${(memory.address() as AddressInfo).port}`) {
    const server = express();
    server.use(express.json());
    server.use((req, _res, next) => { (req as any).actor = actor; next(); });
    server.use("/api", companyMemoryRoutes(db, companyMemoryService(db, url)));
    server.use(errorHandler);
    return request(server);
  }
  const person = { type: "board", source: "session", userId: "greg", companyIds: [companyId], isInstanceAdmin: true };
  const asBob = { type: "agent", agentId: bob, companyId };
  const base = `/api/companies/${companyId}/memory`;

  it("lists only this company's spaces, with real names", async () => {
    const { body } = await app(person).get(base).expect(200);
    expect(body.spaces.map((space: any) => [space.id, space.name, space.count])).toEqual([
      ["company", "Whole company", 1], [`agent:${bob}`, "Bob", 2], [`agent:${priya}`, "Priya", 1],
      [`project:${project}`, "FilmCraft", 0], ["knowledge:video-production", "Video production", 2]]);
  });

  it("hides another agent's memory from an agent", async () => {
    const { body } = await app(asBob).get(base).expect(200);
    expect(body.spaces.map((space: any) => space.id)).not.toContain(`agent:${priya}`);
    await app(asBob).get(`${base}/items`).query({ space: `agent:${priya}` }).expect(403);
    const found = await app(asBob).get(`${base}/search`).query({ q: "render" }).expect(200);
    expect(calls.some(({ url }) => url.includes(priya))).toBe(false);
    expect(found.body.items.map((item: any) => item.spaceName)).toEqual(["Whole company", "Bob", "Video production"]);
    expect(found.body.items[0].text).toBe("Fact from mem-company");
  });

  it("maps topics, documents and activity without another agent's memory", async () => {
    const { body } = await app(person).get(`${base}/insights`).expect(200);
    expect(body.recent[0]).toMatchObject({ text: "Ship on Fridays", kind: "memory" });
    expect(body.topics).toEqual([{ name: "FilmCraft", count: 3, spaces: 3 }, { name: "Friday release", count: 3, spaces: 3 }]);
    expect(body.map.nodes.map((node: any) => node.kind)).toEqual(["company", "agent", "agent", "knowledge", "document", "topic", "topic"]);
    expect(body.map.edges).toHaveLength(7);
    const own = await app(asBob).get(`${base}/insights`).expect(200);
    expect(JSON.stringify(own.body)).not.toContain(priya);
  });

  it("refuses people and agents of another company", async () => {
    await app({ type: "agent", agentId: bob, companyId: randomUUID() }).get(base).expect(403);
    await app({ ...person, isInstanceAdmin: false, companyIds: [] }).get(base).expect(403);
  });

  it("saves to an agent's own space and creates a missing project space", async () => {
    await app(asBob).post(`${base}/items`).send({ space: `agent:${bob}`, text: "Use one build job" }).expect(202);
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: `/v1/default/banks/mem-agent-${bob}/memories`, body: { items: [{ content: "Use one build job" }] } });
    await app(asBob).post(`${base}/items`).send({ space: `project:${project}`, text: "Exports are H.264" }).expect(202);
    expect(calls.filter(({ method }) => method !== "GET").map(({ method }) => method)).toEqual(["POST", "PUT", "POST"]);
  });

  it("keeps agents out of company memory, documents and other agents' spaces", async () => {
    for (const space of ["company", "knowledge:video-production", `agent:${priya}`]) {
      await app(asBob).post(`${base}/items`).send({ space, text: "Something" }).expect(403);
    }
    await app(person).post(`${base}/items`).send({ space: "company", text: "Something" }).expect(202);
  });

  it("does not store secrets or unknown spaces", async () => {
    await app(person).post(`${base}/items`).send({ space: "company", text: "password: hunter2" }).expect(422);
    await app(person).post(`${base}/items`).send({ space: "agent:nope", text: "Something" }).expect(404);
    expect(calls.some(({ method }) => method !== "GET")).toBe(false);
  });

  it("lets only a person forget a memory", async () => {
    await app(asBob).delete(`${base}/items/${factId}`).query({ space: `agent:${bob}` }).expect(403);
    await app(person).delete(`${base}/items/${factId}`).query({ space: `agent:${bob}` }).expect(200);
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", body: { state: "invalidated" } });
    await app(person).delete(`${base}/items/..%2F..%2Fx`).query({ space: "company" }).expect(404);
  });

  it("says when memory is not set up or not answering", async () => {
    expect((await app(person, null).get(base).expect(200)).body).toMatchObject({ configured: false, available: false });
    expect((await app(person, "http://127.0.0.1:9").get(base).expect(200)).body).toMatchObject({ configured: true, available: false });
    await app(person, "http://127.0.0.1:9").get(`${base}/search`).query({ q: "x" }).expect(503);
  });
});
