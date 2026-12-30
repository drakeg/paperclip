import { createTestHarness } from "@paperclipai/plugin-sdk/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";
import manifest, { APP_SLUG } from "../src/manifest.js";
import { createPlugin } from "../src/worker.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const issueId = "33333333-3333-4333-8333-333333333333";
const asPerson = { companyId, actor: { type: "user" as const, userId: "u" } };

describe("Linked tasks and tickets", () => {
  /** A small MallardDesk that keeps tickets, so a test can close one "on the site". */
  let tickets: Map<string, any>, calls: string[], down: boolean, clock: number;
  const touch = (id: string, change: object) => tickets.set(id, { ...tickets.get(id), ...change, updated_at: new Date(clock += 60_000).toISOString() });
  const add = (id: string, change: object = {}) => touch(id, { id, project_id: "1", title: `Ticket ${id}`, description: "", status: "todo", priority: "normal", references: [], ...change });
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const request = async (url: string, init: RequestInit = {}) => {
    const { pathname, searchParams } = new URL(url), path = pathname.split("/api/v1")[1]!, method = init.method ?? "GET", body = init.body ? JSON.parse(String(init.body)) : null;
    calls.push(`${method} ${path}`);
    if (down) throw new Error("offline");
    const [, id, reference] = path.match(/^\/tasks\/(\d+)\/(references)?/) ?? [];
    if (id && !tickets.has(id)) return reply({ error: "Task not found" }, 404);
    if (reference) touch(id!, { references: method === "DELETE" ? [] : [{ provider: "paperclip", ...body }] });
    else if (id && method === "PATCH") {
      if (new Headers(init.headers).get("If-Unmodified-Since-Version") !== tickets.get(id).updated_at) return reply({ error: "stale" }, 409);
      touch(id, body);
    } else if (method === "POST") { const { reference: ref, ...rest } = body; add("50", { ...rest, references: ref ? [ref] : [] }); return reply({ item: tickets.get("50") }, 201); }
    else if (!id) return reply({ items: [...tickets.values()].filter((ticket) => (!searchParams.has("provider") || ticket.references.length) && ticket.updated_at >= (searchParams.get("updated_since") ?? "")), next_after: null });
    return reply({ item: tickets.get(id!) });
  };
  async function start(status = "in_progress") {
    const harness = createTestHarness({ manifest, config: { mallarddeskUrl: "http://work.test", apiToken: { type: "secret_ref", secretId: "22222222-2222-4222-8222-222222222222", version: "latest" } } });
    harness.seed({ companies: [{ id: companyId, name: "Mad", issuePrefix: "MAD" }] as never, issues: [{ id: issueId, companyId, identifier: "MAD-1", title: "Fix login", status, priority: "high" }] as never });
    vi.spyOn(harness.ctx.secrets, "resolve").mockResolvedValue("ws_test");
    // The host finds a task by its name as well as its id; the harness only knows ids.
    const get = harness.ctx.issues.get.bind(harness.ctx.issues);
    vi.spyOn(harness.ctx.issues, "get").mockImplementation((id, company) => get(id === "MAD-1" ? issueId : id, company));
    await createPlugin(request as never).definition.setup(harness.ctx);
    return {
      harness,
      act: (key: string, params: object) => harness.performAction<any>(key, { issueId, ...params }, asPerson),
      tool: (name: string, params: object) => harness.executeConnectorTool<any>(APP_SLUG, name, params, {}, { companyId, agentId: "a", projectId: "" }),
      task: async () => (await get(issueId, companyId))!.status,
      move: async (next: string) => { await harness.ctx.issues.update(issueId, { status: next as never }, companyId); await harness.emit("issue.updated", {}, { companyId, entityId: issueId }); },
      check: () => harness.runJob("check-linked-tickets"),
    };
  }
  beforeEach(() => { tickets = new Map(); calls = []; down = false; clock = Date.parse("2026-01-01T00:00:00Z"); });

  it("closes and reopens the ticket with its task", async () => {
    const { act, move } = await start();
    expect(await act("open-task-ticket", { project: "1" })).toMatchObject({ id: "50", title: "Fix login", status: "doing", priority: "high" });
    await move("done"); expect(tickets.get("50").status).toBe("done");
    await move("in_progress"); expect(tickets.get("50").status).toBe("doing");
    await move("cancelled"); expect(tickets.get("50").status).toBe("done");
  });

  it("closes and reopens the task with its ticket, wherever the ticket was changed", async () => {
    const { harness, act, task, check, move } = await start();
    add("5"); add("6"); await act("link-ticket", { ticket: "#5" });
    expect(tickets.get("5").status).toBe("doing");
    touch("5", { status: "done" }); await check(); expect(await task()).toBe("done");
    // The host reports the app's own change back; it must not bounce.
    calls = []; await harness.emit("issue.updated", {}, { companyId, entityId: issueId }); expect(calls).toEqual([]);
    touch("5", { status: "todo" }); await harness.getData("task-ticket", { companyId, issueId }); expect(await task()).toBe("todo");
    await act("update-ticket", { ticket: "5", change: { status: "done" }, seen: tickets.get("5").updated_at }); expect(await task()).toBe("done");
    await move("todo"); touch("5", { status: "done" }); await harness.getData("tickets", { companyId, project: "1" }); expect(await task()).toBe("done");
  });

  it("never starts work when an open ticket is only moved", async () => {
    const { act, task, check } = await start("backlog");
    add("5"); await act("link-ticket", { ticket: "5" });
    touch("5", { status: "doing" }); await check();
    expect([await task(), tickets.get("5").status]).toEqual(["backlog", "doing"]);
  });

  it("takes the task's status when first linked, so linking never closes a task", async () => {
    const { act, task } = await start();
    add("5", { status: "done" }); await act("link-ticket", { ticket: "5" });
    expect([await task(), tickets.get("5").status]).toEqual(["in_progress", "doing"]);
  });

  it("catches up after MallardDesk was offline", async () => {
    const { act, move, check, task } = await start();
    add("5"); await act("link-ticket", { ticket: "5" });
    down = true; await move("done"); await check(); expect(tickets.get("5").status).toBe("doing");
    down = false; await check(); expect([await task(), tickets.get("5").status]).toEqual(["done", "done"]);
  });

  it("stays away from MallardDesk when no linked ticket is open", async () => {
    const { act, move, check } = await start();
    await move("todo"); await check(); expect(calls).toEqual([]);
    add("5"); await act("link-ticket", { ticket: "5" }); await move("done");
    calls = []; await check(); expect(calls).toEqual([]);
  });

  it("keeps one ticket for each task, and lets go when unlinked or deleted", async () => {
    const { act, move, harness } = await start();
    add("5"); add("6"); add("7", { references: [{ provider: "paperclip", external_id: "MAD-2", url: "" }] });
    await expect(act("link-ticket", { ticket: "7" })).rejects.toThrow("already linked to MAD-2");
    await act("link-ticket", { ticket: "5" });
    await expect(act("link-ticket", { ticket: "6" })).rejects.toThrow("already has ticket #5");
    await act("unlink-ticket", {}); await move("done");
    expect(tickets.get("5")).toMatchObject({ status: "doing", references: [] });
    await act("link-ticket", { ticket: "6" }); tickets.delete("6");
    expect(await harness.getData("task-ticket", { companyId, issueId })).toEqual({ connected: true, link: null, problem: null });
  });

  it("makes agents finish the task instead of closing its ticket", async () => {
    const { tool, task, move } = await start();
    expect((await tool("open_ticket", { project_id: "1", title: "Login", status: "done", paperclip_ticket: "MAD-1" })).content).toBe("Opened: #50 [In progress, high priority] Login");
    expect((await tool("open_ticket", { project_id: "1", title: "Again", paperclip_ticket: "MAD-1" })).content).toContain("Already open: #50");
    expect(await tool("update_ticket", { ticket_id: "50", status: "done" })).toMatchObject({ error: expect.stringContaining("Change MAD-1 in Paperclip") });
    expect(await tool("open_ticket", { project_id: "1", title: "X", paperclip_ticket: "MAD-99" })).toMatchObject({ error: expect.stringContaining("no such Paperclip task") });
    expect(await task()).toBe("in_progress");
    await move("done"); expect(tickets.get("50").status).toBe("done");
  });
});
