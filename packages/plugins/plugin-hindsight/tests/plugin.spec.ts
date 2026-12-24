import { createTestHarness } from "@paperclipai/plugin-sdk/testing";
import { pluginManifestV1Schema } from "@paperclipai/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import manifest, { APP_SLUG } from "../src/manifest.js";
import { createPlugin } from "../src/worker.js";

const companyId = "11111111-1111-4111-8111-111111111111", jane = "22222222-2222-4222-8222-222222222222", bob = "33333333-3333-4333-8333-333333333333";
const item = "44444444-4444-4444-8444-444444444444";
type Call = { url: string; method: string; body: any; auth: string | null };

describe("Hindsight app", () => {
  let calls: Call[], down: boolean;
  const request = vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : null, auth: new Headers(init.headers).get("authorization") });
    if (down) throw new TypeError("fetch failed");
    const path = url.split("/v1/default")[1]!;
    const reply = path === "/banks" ? { banks: [{ bank_id: "mad-company", fact_count: 1 }, { bank_id: `mad-agent-${jane}`, fact_count: 2 }, { bank_id: `mad-agent-${bob}`, fact_count: 3 }, { bank_id: "other-company", fact_count: 9 }] }
      : path === "/knowledge-banks" ? { banks: [{ bank_id: "mad-knowledge-run-books", document_count: 1, passage_count: 4 }, { bank_id: "other-knowledge-x", document_count: 5 }] }
      : path.includes("/recall") ? { results: [{ id: item, text: "Use port 3100 | Involving: Jane" }] }
      : path.endsWith("/search") ? { results: [{ document_id: "d", index: 0, filename: "Deploy.md", text: "Back up first" }] }
      : path.includes("/documents") ? { documents: [{ document_id: "d", filename: "Deploy.md" }] }
      : path.includes("/memories/list") ? { total: 1, items: [{ id: item, text: "Use port 3100", entities: "Docker, user", mentioned_at: new Date().toISOString() }] } : {};
    return new Response(JSON.stringify(reply), { status: 200 });
  });

  async function start(config: Record<string, unknown> = { hindsightUrl: "http://memory.test:8888/", consoleUrl: "javascript:alert(1)" }) {
    const harness = createTestHarness({ manifest, config });
    harness.seed({ companies: [{ id: companyId, name: "Mad", issuePrefix: "MAD" }] as never,
      agents: [{ id: jane, companyId, name: "Jane", status: "idle" }, { id: bob, companyId, name: "Bob", status: "idle" }] as never });
    const plugin = createPlugin(request as never);
    await plugin.definition.setup(harness.ctx);
    return { harness, plugin };
  }
  const asPerson = { companyId, actor: { type: "user" as const, userId: "u" } };
  beforeEach(() => { calls = []; down = false; request.mockClear(); });

  it("has a manifest the host accepts", () => {
    const parsed = pluginManifestV1Schema.safeParse(manifest);
    expect(parsed.error?.issues ?? []).toEqual([]);
  });

  it("shows only this company's memory, and only a web address as the console link", async () => {
    const { harness } = await start();
    const overview = await harness.getData<any>("overview", { companyId });
    expect(overview).toMatchObject({ configured: true, available: true, consoleUrl: null });
    expect(overview.spaces.map((space: any) => [space.id, space.count])).toEqual([["company", 1], [`agent:${bob}`, 3], [`agent:${jane}`, 2], ["knowledge:run-books", 1]]);
    const insights = await harness.getData<any>("insights", { companyId });
    expect(insights.topics.map(({ name }: any) => name)).toEqual(["Docker"]);
  });

  it("explains a missing address and an outage without failing the page", async () => {
    expect(await (await start({})).harness.getData("overview", { companyId })).toMatchObject({ configured: false });
    const { harness } = await start(); down = true;
    expect(await harness.getData("overview", { companyId })).toMatchObject({ configured: true, available: false });
  });

  it("lets agents search shared memory and their own, never another agent's", async () => {
    const { harness } = await start();
    const result = await harness.executeConnectorTool<any>(APP_SLUG, "search_memory", { query: "port" }, {}, { companyId, agentId: jane, projectId: "" });
    expect(result.content).toContain("[Jane] Use port 3100");
    expect(result.content).toContain("[Run books] Deploy.md: Back up first");
    expect(calls.some(({ url }) => url.includes(bob))).toBe(false);
  });

  it("saves an agent's lesson to its own space and refuses secrets", async () => {
    const { harness } = await start();
    const run = { companyId, agentId: jane, projectId: "" };
    expect(await harness.executeConnectorTool(APP_SLUG, "save_memory", { text: "Always back up first" }, {}, run)).toMatchObject({ content: expect.stringContaining("Saved") });
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: `http://memory.test:8888/v1/default/banks/mad-agent-${jane}/memories` });
    const before = calls.length;
    expect(await harness.executeConnectorTool(APP_SLUG, "save_memory", { text: "password: hunter22" }, {}, run)).toMatchObject({ error: expect.stringContaining("password or key") });
    expect(await harness.executeConnectorTool(APP_SLUG, "save_memory", { text: "Share me", share_with: "project" }, {}, run)).toMatchObject({ error: expect.stringContaining("no project") });
    expect(calls.slice(before).some(({ method }) => method === "POST")).toBe(false);
  });

  it("lets only a person save or forget from the page", async () => {
    const { harness } = await start();
    await expect(harness.performAction("save", { space: "company", text: "hello there" }, { companyId, actor: { type: "agent", agentId: jane } })).rejects.toThrow("Only a person");
    await harness.performAction("save", { space: "company", text: "hello there" }, asPerson);
    expect(calls.at(-1)!.url).toContain("/banks/mad-company/memories");
    await harness.performAction("forget", { space: "company", item }, asPerson);
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", body: { state: "invalidated" } });
    await expect(harness.performAction("forget", { space: "company", item: "../../x" }, asPerson)).rejects.toThrow("not found");
    await expect(harness.performAction("save", { space: "knowledge:run-books", text: "hello there" }, asPerson)).rejects.toThrow("can't save");
  });

  it("tests the connection before saving settings", async () => {
    const { plugin } = await start();
    expect(await plugin.definition.onValidateConfig!({ hindsightUrl: "ftp://x" })).toMatchObject({ ok: false });
    expect(await plugin.definition.onValidateConfig!({ hindsightUrl: "http://memory.test:8888" })).toMatchObject({ ok: true });
    down = true;
    expect(await plugin.definition.onValidateConfig!({ hindsightUrl: "http://localhost:8888" })).toMatchObject({ ok: false, errors: [expect.stringContaining("host.docker.internal")] });
  });
});
