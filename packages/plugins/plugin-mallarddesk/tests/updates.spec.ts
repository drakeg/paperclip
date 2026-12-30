import { createHmac } from "node:crypto";
import { createTestHarness } from "@paperclipai/plugin-sdk/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import manifest, { WEBHOOK_KEY } from "../src/manifest.js";
import { signingSecret } from "../src/updates.js";
import { createPlugin } from "../src/worker.js";

const companyId = "11111111-1111-4111-8111-111111111111", issueId = "33333333-3333-4333-8333-333333333333";
const asPerson = { companyId, actor: { type: "user" as const, userId: "u" } };

describe("Changes sent by MallardDesk", () => {
  let calls: { method: string; path: string; body: any }[], refuse: string | null, status: string;
  const ticket = () => ({ id: "5", project_id: "1", title: "Fix login", description: "", status, priority: "normal", updated_at: "2026-01-01T00:00:00+00:00", references: [{ provider: "paperclip", external_id: "MAD-1", url: "" }] });
  const request = async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname.split("/api/v1")[1]!, method = init.method ?? "GET", body = init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ method, path, body });
    if (path === "/webhook/" && refuse) return new Response(JSON.stringify({ error: refuse }), { status: 422 });
    return new Response(JSON.stringify(path === "/projects/" ? { items: [], next_after: null, space: { name: "Studio" } } : { item: path.startsWith("/tasks/") ? ticket() : null }), { status: 200 });
  };
  async function start(publicUrl: string | undefined = "https://paperclip.test/") {
    const config: Record<string, unknown> = { mallarddeskUrl: "http://work.test", publicUrl, apiToken: { type: "secret_ref", secretId: "22222222-2222-4222-8222-222222222222", version: "latest" } };
    const harness = createTestHarness({ manifest, config });
    harness.seed({ companies: [{ id: companyId, name: "Mad", issuePrefix: "MAD" }] as never, issues: [{ id: issueId, companyId, identifier: "MAD-1", title: "Fix login", status: "in_progress", priority: "high" }] as never });
    vi.spyOn(harness.ctx.secrets, "resolve").mockResolvedValue("ws_test");
    const get = harness.ctx.issues.get.bind(harness.ctx.issues);
    vi.spyOn(harness.ctx.issues, "get").mockImplementation((id, company) => get(id === "MAD-1" ? issueId : id, company));
    const plugin = createPlugin(request as never);
    await plugin.definition.setup(harness.ctx);
    const send = (events: object[], { key = signingSecret("ws_test"), at = Math.floor(Date.now() / 1000), change = "" } = {}) => {
      const rawBody = JSON.stringify({ version: "1", workspace_id: "9", events });
      const signature = createHmac("sha256", key).update(`${at}.${rawBody}`).digest("hex");
      return plugin.definition.onWebhook!({ endpointKey: WEBHOOK_KEY, headers: { "mallarddesk-signature": `t=${at},v1=${signature}` }, rawBody: rawBody + change, requestId: "r" });
    };
    return { harness, send, config, task: async () => (await get(issueId, companyId))!.status, open: () => harness.getData<any>("overview", { companyId }), asked: () => calls.filter(({ path }) => path === "/webhook/") };
  }
  const changed = { id: "1", type: "task.updated", task_id: "5", references: [{ provider: "paperclip", external_id: "MAD-1" }] };
  beforeEach(() => { calls = []; refuse = null; status = "doing"; });
  afterEach(() => { vi.useRealTimers(); });

  it("closes the task as soon as the ticket is closed", async () => {
    const { harness, send, task } = await start();
    await harness.performAction("link-ticket", { issueId, ticket: "5" }, asPerson);
    await send([{ id: "0", type: "ping" }]);
    status = "done";
    await send([changed, { ...changed, id: "2" }, { id: "3", type: "comment.created", task_id: "5" }]);
    await vi.waitFor(async () => expect(await task()).toBe("done"));
    status = "todo"; await send([changed]);
    await vi.waitFor(async () => expect(await task()).toBe("todo"));
  });

  it("does its work inside the company it is for, because Paperclip refuses other calls while busy", async () => {
    const { harness, send, open, task } = await start();
    await harness.performAction("link-ticket", { issueId, ticket: "5" }, asPerson);
    await open();
    const emit = vi.spyOn(harness.ctx.events, "emit").mockResolvedValue();
    for (const method of ["get", "set"] as const) vi.spyOn(harness.ctx.state, method).mockRejectedValue(new Error("Missing or unknown invocation scope"));
    vi.spyOn(harness.ctx.companies, "list").mockRejectedValue(new Error("Missing or unknown invocation scope"));
    status = "done"; await send([changed]);
    expect(emit).toHaveBeenLastCalledWith("tickets-changed", companyId, { tickets: ["5"] });
    await harness.runJob("check-linked-tickets");
    expect(emit).toHaveBeenLastCalledWith("check", companyId, {});
    expect(await task()).toBe("in_progress");
  });

  it("refuses messages that aren't genuine, before doing anything", async () => {
    const { send, open } = await start();
    await open(); calls = [];
    for (const forged of [{ key: "wrong" }, { at: 1_700_000_000 }, { change: " " }]) await expect(send([changed], forged)).rejects.toThrow("isn't signed");
    await send([{ ...changed, references: [] }]);
    expect(calls).toEqual([]);
  });

  it("asks once, says why it can't, and stops when the address is removed", async () => {
    const { open, asked, config, harness } = await start();
    expect((await open()).updates).toEqual({ on: true, problem: null });
    await open(); await harness.runJob("check-linked-tickets");
    expect(asked()).toEqual([{ method: "PUT", path: "/webhook/", body: { url: `https://paperclip.test/api/plugins/${manifest.id}/webhooks/changes`, secret: signingSecret("ws_test") } }]);
    refuse = "It can't be reached."; harness.setConfig({ ...config, publicUrl: "https://elsewhere.test" });
    expect((await open()).updates).toEqual({ on: false, problem: "It can't be reached." });
    refuse = null; harness.setConfig({ ...config, publicUrl: "" });
    expect((await open()).updates).toEqual({ on: false, problem: null });
    expect(asked().at(-1)!.method).toBe("DELETE");
    const count = asked().length; await open(); expect(asked()).toHaveLength(count);
  });
});
