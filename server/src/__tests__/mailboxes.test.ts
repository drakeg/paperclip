import { randomUUID } from "node:crypto";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agents, companies, createDb, issues, issueThreadInteractions } from "@paperclipai/db";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";
import { errorHandler } from "../middleware/index.js";
import { mailboxRoutes } from "../routes/mailboxes.js";

const support = await getEmbeddedPostgresTestSupport();
const describeDb = support.supported ? describe : describe.skip;

describeDb("mailboxes", () => {
  let db!: ReturnType<typeof createDb>;
  let tempDb: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>> | null = null;
  const companyId = randomUUID();
  const otherCompanyId = randomUUID();
  const bob = randomUUID();
  const priya = randomUUID();
  const outsider = randomUUID();
  let seq = 0;

  beforeAll(async () => {
    tempDb = await startEmbeddedPostgresTestDatabase("paperclip-mailboxes-");
    db = createDb(tempDb.connectionString);
    await db.insert(companies).values([
      { id: companyId, name: "Mail Co", issuePrefix: "MBX", requireBoardApprovalForNewAgents: false },
      { id: otherCompanyId, name: "Other Co", issuePrefix: "OTH", requireBoardApprovalForNewAgents: false },
    ]);
    const agent = (id: string, company: string, name: string) => ({
      id, companyId: company, name, role: "engineer", status: "idle", adapterType: "codex_local",
      adapterConfig: {}, runtimeConfig: {}, permissions: {},
    });
    await db.insert(agents).values([agent(bob, companyId, "Bob"), agent(priya, companyId, "Priya"), agent(outsider, otherCompanyId, "Out")]);

    const open = await task({ assigneeAgentId: priya });
    await ask(open, "Is it ready?", { createdByAgentId: bob, addresseeAgentId: priya });
    await ask(open, "Anyone there?", { createdByAgentId: bob });
    await ask(open, "Can Greg decide?", { createdByAgentId: bob, addresseeUserId: "greg" });
    await ask(open, "Private to Ann", { createdByAgentId: bob, addresseeUserId: "ann" });
    await ask(open, "Old one", { createdByAgentId: bob, addresseeAgentId: priya, status: "answered", resolvedByAgentId: priya, resolvedAt: new Date() });
    await ask(await task({ status: "done" }), "On a closed task", { createdByAgentId: bob, addresseeAgentId: priya });
    await ask(await task({ hiddenAt: new Date() }), "On a hidden task", { createdByAgentId: bob, addresseeAgentId: priya });
  }, 30_000);

  afterAll(async () => {
    await db?.$client.end({ timeout: 1 });
    await tempDb?.cleanup();
  });

  async function task(values: Partial<typeof issues.$inferInsert>) {
    const id = randomUUID();
    seq += 1;
    await db.insert(issues).values({
      id, companyId, identifier: `MBX-${seq}`, title: `Task ${seq}`, status: "todo", priority: "medium",
      originKind: "manual", originFingerprint: `mbx-${seq}`, ...values,
    });
    return id;
  }

  async function ask(issueId: string, prompt: string, values: Partial<typeof issueThreadInteractions.$inferInsert>) {
    await db.insert(issueThreadInteractions).values({
      companyId, issueId, kind: "ask_user_questions", status: "pending",
      payload: { version: 1, questions: [{ id: "q", prompt, selectionMode: "single", options: [] }] } as never, ...values,
    });
  }

  function app(actor: Record<string, unknown>) {
    const server = express();
    server.use((req, _res, next) => { (req as any).actor = actor; next(); });
    server.use("/api", mailboxRoutes(db));
    server.use(errorHandler);
    return request(server);
  }
  const greg = () => app({ type: "board", source: "session", userId: "greg", companyIds: [companyId], isInstanceAdmin: true });
  const agentActor = (agentId: string) => app({ type: "agent", source: "agent_jwt", agentId, companyId });
  const prompts = (body: { items: { excerpt: string }[] }) => body.items.map((item) => item.excerpt).sort();

  it("counts open requests and tasks for everyone, including requests sent to no one", async () => {
    const { status, body } = await greg().get(`/api/companies/${companyId}/mailboxes`);
    expect(status, JSON.stringify(body)).toBe(200);
    expect(body).toEqual({
      me: { requests: 2 },
      unaddressed: { requests: 1 },
      agents: [{ agentId: bob, requests: 0, tasks: 0 }, { agentId: priya, requests: 1, tasks: 1 }],
    });
  });

  it("separates waiting, sent and answered, and leaves out closed and hidden tasks", async () => {
    const box = async (owner: string, name: string) =>
      prompts((await greg().get(`/api/companies/${companyId}/mailboxes/${owner}?box=${name}`)).body);
    expect(await box(priya, "inbox")).toEqual(["Is it ready?"]);
    expect(await box(priya, "history")).toEqual(["Old one"]);
    expect(await box("unaddressed", "inbox")).toEqual(["Anyone there?"]);
    expect(await box("me", "inbox")).toEqual(["Anyone there?", "Can Greg decide?"]);
    expect(await box(bob, "sent")).toContain("Is it ready?");
    expect(await box(bob, "sent")).not.toContain("On a hidden task");
  });

  it("pages through a long mailbox", async () => {
    const url = `/api/companies/${companyId}/mailboxes/${bob}?box=sent&limit=2`;
    const first = (await greg().get(url)).body;
    const second = (await greg().get(`${url}&offset=2`)).body;
    expect(first).toMatchObject({ hasMore: true });
    expect(new Set([...first.items, ...second.items].map((item: { id: string }) => item.id)).size).toBe(4);
  });

  it("gives an agent its own mailbox only", async () => {
    const own = await agentActor(priya).get("/api/agents/me/mailbox");
    expect(own.status, JSON.stringify(own.body)).toBe(200);
    expect(prompts(own.body)).toEqual(["Is it ready?"]);
    expect((await agentActor(priya).get(`/api/companies/${companyId}/mailboxes/${bob}`)).status).toBe(403);
    expect((await greg().get("/api/agents/me/mailbox")).status).toBe(401);
  });

  it("rejects other companies, other companies' agents and people's ids", async () => {
    const stranger = app({ type: "board", source: "session", userId: "eve", companyIds: [otherCompanyId], isInstanceAdmin: false });
    expect((await stranger.get(`/api/companies/${companyId}/mailboxes`)).status).toBe(403);
    expect((await greg().get(`/api/companies/${companyId}/mailboxes/${outsider}`)).status).toBe(404);
    expect((await greg().get(`/api/companies/${companyId}/mailboxes/ann`)).status).toBe(400);
  });
});
