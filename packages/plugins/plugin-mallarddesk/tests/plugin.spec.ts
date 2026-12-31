import { createHash } from "node:crypto";
import { createTestHarness } from "@paperclipai/plugin-sdk/testing";
import { pluginManifestV1Schema } from "@paperclipai/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import manifest, { APP_SLUG } from "../src/manifest.js";
import { createPlugin } from "../src/worker.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const secret = { type: "secret_ref", secretId: "22222222-2222-4222-8222-222222222222", version: "latest" };
type Call = { path: string; method: string; body: any; headers: Headers };

describe("MallardDesk app", () => {
  let calls: Call[], fail: number | null;
  const ticket = (id: string, status = "todo") => ({ id, project_id: "1", title: `Ticket ${id}`, description: "Do it", status, priority: "normal", updated_at: "2026-01-01T00:00:00+00:00", references: [] });
  const request = vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.split("/api/v1")[1]!, method = init.method ?? "GET", body = init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ path, method, body, headers: new Headers(init.headers) });
    if (fail) return new Response(JSON.stringify({ error: "nope" }), { status: fail });
    const reply = path.startsWith("/projects/?") ? { space: { id: "9", name: "Studio" }, items: [{ id: "1", name: "Website", pages: 1, tasks: { backlog: 1, todo: 1, doing: 0, done: 2 } }], next_after: null }
      : path.startsWith("/tasks/?") ? (path.endsWith("after=0") ? { items: [ticket("5"), ticket("6", "done")], next_after: "6" } : { items: [ticket("7", "doing")], next_after: null })
      : path.includes("/pages/") ? { item: { id: "3", project_id: "1", title: body?.title ?? "Runbook", body: body?.body ?? "Text", version: 2, updated_at: "" }, items: [], next_after: null }
      : { item: { ...ticket("8"), ...body }, replayed: body?.reference?.external_id === "MAD-1" };
    return new Response(JSON.stringify(reply), { status: 200 });
  });
  async function start(config: Record<string, unknown> = { mallarddeskUrl: "http://work.test:8094/", apiToken: secret }) {
    const harness = createTestHarness({ manifest, config });
    harness.seed({ companies: [{ id: companyId, name: "Mad", issuePrefix: "MAD" }] as never });
    vi.spyOn(harness.ctx.secrets, "resolve").mockResolvedValue("ws_test");
    const plugin = createPlugin(request as never);
    await plugin.definition.setup(harness.ctx);
    const tool = (name: string, params: unknown = {}) => harness.executeConnectorTool<any>(APP_SLUG, name, params, {}, { companyId, agentId: "a", projectId: "" });
    return { harness, plugin, tool };
  }
  const asPerson = { companyId, actor: { type: "user" as const, userId: "u" } };
  beforeEach(() => { calls = []; fail = null; });

  it("has a manifest the host accepts", () => { expect(pluginManifestV1Schema.safeParse(manifest).error?.issues ?? []).toEqual([]); });

  it("shows projects, and says what is wrong when it can't", async () => {
    const { harness } = await start();
    expect(await harness.getData("overview", { companyId })).toMatchObject({ available: true, openUrl: "http://work.test:8094", space: "Studio", projects: [{ name: "Website" }] });
    expect(calls[0]!.headers.get("authorization")).toBe("Bearer ws_test");
    fail = 401;
    expect(await harness.getData("overview", { companyId })).toMatchObject({ available: false, reason: expect.stringContaining("Connect again"), needsConnect: true, address: "http://work.test:8094" });
    fail = 404;
    expect(await harness.getData("overview", { companyId })).toMatchObject({ available: false, reason: expect.stringContaining("too old") });
    expect(await (await start({})).harness.getData("overview", { companyId })).toMatchObject({ configured: false, needsConnect: true });
  });

  it("reads every page of tickets and leaves closed ones out for agents", async () => {
    const { harness, tool } = await start();
    expect((await harness.getData<any[]>("tickets", { companyId, project: "1" })).map(({ id }) => id)).toEqual(["5", "6", "7"]);
    const { content } = await tool("list_tickets", { project_id: 1 });
    expect(content).toBe("#5 [To do] Ticket 5\n#7 [In progress] Ticket 7");
  });

  it("reads the stored key once for many calls, and again after it is refused or a minute has passed", async () => {
    const { harness, tool } = await start(), resolve = vi.mocked(harness.ctx.secrets.resolve);
    resolve.mockClear();
    for (let n = 0; n < 40; n += 1) await tool("read_ticket", { ticket_id: "8" });
    expect(resolve.mock.calls.length).toBeLessThanOrEqual(1);
    fail = 401; await tool("read_ticket", { ticket_id: "8" }); fail = null;
    resolve.mockClear(); resolve.mockResolvedValue("ws_new");
    await tool("read_ticket", { ticket_id: "8" });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(calls.at(-1)!.headers.get("authorization")).toBe("Bearer ws_new");
    vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ["Date"] });
    try { await tool("read_ticket", { ticket_id: "8" }); expect(resolve).toHaveBeenCalledTimes(2); } finally { vi.useRealTimers(); }
  });

  it("opens a ticket and closes it", async () => {
    const { tool } = await start();
    expect((await tool("open_ticket", { project_id: "1", title: "Fix login" })).content).toContain("Opened");
    expect(calls.at(-1)).toMatchObject({ path: "/tasks/", body: { status: "todo", title: "Fix login" } });
    expect((await tool("update_ticket", { ticket_id: "8", status: "done" })).content).toContain("[Done]");
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", path: "/tasks/8/", body: { status: "done" } });
  });

  it("refuses bad ids, statuses, secrets and blind overwrites before calling MallardDesk", async () => {
    const { tool } = await start();
    for (const [name, params] of [["read_ticket", { ticket_id: "../projects" }], ["update_ticket", { ticket_id: "1", status: "closed" }], ["update_ticket", { ticket_id: "1" }],
      ["write_doc", { project_id: "1", title: "Keys", body: "password: hunter2" }], ["write_doc", { project_id: "1", title: "Runbook", body: "New", doc_id: "3" }]] as const) {
      expect(await tool(name, params), name).toMatchObject({ error: expect.any(String) });
    }
    expect(calls).toEqual([]);
  });

  it("lets a person edit, and never saves over someone else's change", async () => {
    const { harness } = await start();
    await harness.performAction("update-ticket", { ticket: "5", change: { status: "doing" }, seen: "v1" }, asPerson);
    expect(calls.at(-1)!.headers.get("If-Unmodified-Since-Version")).toBe("v1");
    await harness.performAction("save-doc", { project: "1", doc: "3", version: 1, title: "Runbook", body: "New" }, asPerson);
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", path: "/projects/1/pages/3/", body: { version: 1 } });
    fail = 409;
    await expect(harness.performAction("update-ticket", { ticket: "5", change: { status: "done" }, seen: "old" }, asPerson)).rejects.toThrow("Someone else changed this first");
    await expect(harness.performAction("create-project", { name: "X" }, { companyId, actor: { type: "agent", agentId: "a" } })).rejects.toThrow("Only a person");
  });

  it("keeps installations from before the rename working", async () => {
    // Paperclip stores these with each installation; a new value would orphan its settings, links and agent access.
    expect([manifest.id, APP_SLUG, manifest.instanceConfigSchema!.required]).toEqual(["madmallard.mallarddesk", "mallarddesk", ["mallarddeskUrl"]]);
    expect(manifest.ui!.slots!.filter(({ type }) => type === "page").map((slot) => slot.routePath)).toEqual(["mallarddesk", "workstead"]);
    for (const host of ["madmallard-workstead.vercel.app", "workstead-xi.vercel.app"]) {
      request.mockClear();
      const { harness } = await start({ mallarddeskUrl: `https://${host}`, apiToken: secret });
      expect(await harness.getData("overview", { companyId })).toMatchObject({ available: true, openUrl: "https://mallarddesk.vercel.app" });
      expect(request.mock.calls[0]![0]).toMatch(/^https:\/\/mallarddesk\.vercel\.app\/api\/v1\//);
    }
    // Somebody else's site: never redirected to ours.
    expect(await (await start({ mallarddeskUrl: "https://workstead.vercel.app", apiToken: secret })).harness.getData("overview", { companyId })).toMatchObject({ openUrl: "https://workstead.vercel.app" });
  });

  it("tests the connection before saving settings", async () => {
    const { plugin } = await start(), check = plugin.definition.onValidateConfig!;
    expect(await check({ mallarddeskUrl: "nope", apiToken: secret })).toMatchObject({ ok: false });
    fail = 401; expect(await check({ mallarddeskUrl: "http://work.test", apiToken: secret })).toMatchObject({ ok: true });
    fail = 302; expect(await check({ mallarddeskUrl: "http://work.test", apiToken: secret })).toMatchObject({ ok: false, errors: [expect.stringContaining("finished being set up")] });
    fail = 404; expect(await check({ mallarddeskUrl: "http://work.test", apiToken: secret })).toMatchObject({ ok: false, errors: [expect.stringContaining("Update MallardDesk")] });
  });

  it("connects with an approval that works once, for the person who asked", async () => {
    let site = "/login/?next=x", redeemed: any = null;
    const remote = vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url.endsWith("/connect/")) return new Response(null, { status: 302, headers: { location: site } });
      redeemed = JSON.parse(String(init.body)); return new Response(JSON.stringify({ token: "ws_new" }), { status: 201 });
    });
    const harness = createTestHarness({ manifest, config: {} });
    harness.seed({ companies: [{ id: companyId, name: "Mad", issuePrefix: "MAD" }] as never });
    await createPlugin(remote as never).definition.setup(harness.ctx);
    const begin = (address = "work.test", returnTo = "http://localhost:3100/MAD/mallarddesk?x=1") => harness.performAction<any>("start-connect", { address, returnTo }, asPerson);
    const { approveUrl } = await begin(), query = new URL(approveUrl).searchParams;
    expect(new URL(approveUrl).origin).toBe("https://work.test");
    expect(query.get("return_to")).toBe("http://localhost:3100/MAD/mallarddesk");
    const back = { state: query.get("state"), code: "once" };
    await expect(harness.performAction("finish-connect", back, { ...asPerson, actor: { type: "user", userId: "someone-else" } })).rejects.toThrow("expired");
    expect(await harness.performAction("finish-connect", back, asPerson)).toEqual({ url: "https://work.test", token: "ws_new" });
    expect(createHash("sha256").update(redeemed.verifier).digest("base64url")).toBe(query.get("challenge"));
    await expect(harness.performAction("finish-connect", back, asPerson)).rejects.toThrow("expired");
    await expect(begin("work.test", "http://192.168.1.5:3100/x")).rejects.toThrow("localhost or over HTTPS");
    site = "/installation/"; await expect(begin()).rejects.toThrow("no database yet");
    site = "/setup/"; await expect(begin()).rejects.toThrow("admin account first");
  });
});
