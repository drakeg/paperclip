import { createTestHarness } from "@paperclipai/plugin-sdk/testing";
import { pluginManifestV1Schema } from "@paperclipai/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deskAddress } from "../src/creator-desk.js";
import manifest, { APP_SLUG } from "../src/manifest.js";
import { createPlugin } from "../src/worker.js";

const companyId = "11111111-1111-4111-8111-111111111111", other = "55555555-5555-4555-8555-555555555555", jane = "22222222-2222-4222-8222-222222222222";
const secret = { type: "secret_ref", secretId: "44444444-4444-4444-8444-444444444444", version: "latest" };
type Call = { url: string; body: any; auth: string | null };

describe("Creator Desk app", () => {
  let calls: Call[], answer: (name: string) => Response, clock: number;
  const ok = (value: unknown) => new Response(JSON.stringify({ ok: true, value }));
  const fail = (status: number, message: string) => new Response(JSON.stringify({ ok: false, error: { message } }), { status });
  const normal = (name: string) => ok(name === "get_channel" ? { connected: true, channel: { title: "Mad Mallards", views: 5, subscribers: 2, videos: 1 } }
    : name === "videos_to_review" ? { total: 0, videos: [] } : name === "comment_insights" ? { total: 0, insights: [], topics: [] }
    : name === "competitor_changes" ? { total: 0, changes: [] } : name === "list_ideas" ? { total: 0, ideas: [] } : { ideaId: "x" });
  const request = vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, body: init.body ? JSON.parse(String(init.body)) : null, auth: new Headers(init.headers).get("authorization") });
    return answer(url.split("/").at(-1)!);
  });
  async function start(config: Record<string, unknown> = { apiKey: secret }) {
    const harness = createTestHarness({ manifest, config });
    harness.ctx.secrets.resolve = async () => "cdk_test";
    harness.seed({ companies: [{ id: companyId, name: "Mad", issuePrefix: "MAD" }, { id: other, name: "Other", issuePrefix: "OTH" }] as never,
      agents: [{ id: jane, companyId, name: "Jane Doe", status: "idle" }] as never });
    const plugin = createPlugin(request as never, () => clock);
    await plugin.definition.setup(harness.ctx);
    return { harness, plugin };
  }
  const run = { companyId, agentId: jane, projectId: "" };
  const names = () => calls.map(({ url }) => url.split("/").at(-1));
  beforeEach(() => { calls = []; answer = normal; clock = Date.parse("2027-01-01T12:00:00Z"); request.mockClear(); });

  it("has a manifest the host accepts, with nothing that publishes", () => {
    expect(pluginManifestV1Schema.safeParse(manifest).error?.issues ?? []).toEqual([]);
    const tools = (manifest.apps![0]!.methods[0] as any).tools.list as { name: string; risk: string }[];
    expect(tools.filter(({ risk }) => risk !== "read").map(({ name }) => name)).toEqual(["propose_idea", "propose_video_draft"]);
  });

  it("sends the key only to this computer", () => {
    expect(deskAddress("")).toBe("http://127.0.0.1:47821");
    expect(deskAddress("http://host.docker.internal:47821/")).toBe("http://host.docker.internal:47821");
    for (const bad of ["http://example.com", "https://127.0.0.1.example.com", "http://user:pass@localhost", "file:///etc/passwd", "nonsense"]) expect(deskAddress(bad)).toBeNull();
  });

  it("shows the channel, and reuses a recent answer until asked again", async () => {
    const { harness } = await start();
    expect(await harness.getData("overview", { companyId })).toMatchObject({ configured: true, problem: null, data: { channel: { title: "Mad Mallards" } } });
    expect(names()).toEqual(["get_channel", "videos_to_review", "comment_insights", "competitor_changes", "list_ideas"]);
    expect(calls.every(({ auth, url }) => auth === "Bearer cdk_test" && url.startsWith("http://127.0.0.1:47821/v1/tools/"))).toBe(true);
    await harness.getData("overview", { companyId });
    expect(calls).toHaveLength(5);
    await harness.getData("overview", { companyId, again: 1 });
    expect(calls).toHaveLength(10);
    clock += 61_000;
    await harness.getData("overview", { companyId });
    expect(calls).toHaveLength(15);
  });

  it("explains each way it can be unavailable without failing the page", async () => {
    expect(await (await start({})).harness.getData("overview", { companyId })).toMatchObject({ configured: false, data: null });
    const { harness } = await start();
    const problem = async () => (await harness.getData<any>("overview", { companyId })).problem;
    answer = () => { throw new TypeError("fetch failed"); };
    expect(await problem()).toContain("isn't answering");
    answer = () => fail(401, "x");
    expect(await problem()).toContain("refused the key");
    answer = () => fail(400, "Creator Desk has another channel open. This key works while “A” is selected.");
    expect(await problem()).toContain("another channel open");
    answer = () => new Response("<html>");
    expect(await problem()).toContain("Something else answered");
    expect(await (await start({ apiKey: secret, address: "http://evil.test" })).harness.getData("overview", { companyId })).toMatchObject({ problem: expect.stringContaining("on this computer") });
  });

  it("passes reads through, signs what an agent leaves, and lists it for that company only", async () => {
    const { harness } = await start();
    const tool = (name: string, input: unknown) => harness.executeConnectorTool<any>(APP_SLUG, name, input, {}, run);
    expect((await tool("list_ideas", { limit: 3 })).content).toContain("ideas");
    expect(calls.at(-1)!.body).toEqual({ limit: 3 });
    await Promise.all([tool("propose_idea", { title: "Hitch myths", notes: "Asked twice" }),
      tool("propose_video_draft", { videoId: "abcdefghijk", label: "a much clearer title", tags: ["rv"] })]);
    expect(calls.find(({ url }) => url.endsWith("propose_idea"))!.body.notes).toBe("From Jane Doe in Paperclip.\n\nAsked twice");
    const label = calls.find(({ url }) => url.endsWith("propose_video_draft"))!.body.label as string;
    expect(label).toMatch(/^Jane: a much/);
    expect(label.length).toBeLessThanOrEqual(20);
    const { proposals } = await harness.getData<any>("overview", { companyId });
    expect(proposals.map(({ agent, kind, title }: any) => [agent, kind, title]).sort()).toEqual([["Jane Doe", "draft", "New tags"], ["Jane Doe", "idea", "Hitch myths"]]);
    expect((await harness.getData<any>("overview", { companyId: other })).proposals).toEqual([]);
  });

  it("tells an agent why a request was refused, and records nothing", async () => {
    const { harness } = await start();
    answer = () => fail(400, "An idea with that title is already saved.");
    expect(await harness.executeConnectorTool(APP_SLUG, "propose_idea", { title: "Hitch myths" }, {}, run)).toEqual({ error: "An idea with that title is already saved." });
    answer = () => { throw new TypeError("fetch failed"); };
    expect(await harness.executeConnectorTool(APP_SLUG, "get_channel", {}, {}, run)).toMatchObject({ error: expect.stringContaining("do not retry") });
    answer = normal;
    expect((await harness.getData<any>("overview", { companyId })).proposals).toEqual([]);
  });

  it("tests the address without sending the key", async () => {
    const { plugin } = await start();
    const check = plugin.definition.onValidateConfig!;
    expect(await check({})).toMatchObject({ ok: false });
    expect(await check({ apiKey: secret, address: "http://example.com" })).toMatchObject({ ok: false });
    answer = () => fail(401, "This key is missing");
    expect(await check({ apiKey: secret })).toMatchObject({ ok: true });
    expect(calls).toEqual([{ url: "http://127.0.0.1:47821/v1/tools", body: null, auth: null }]);
    answer = () => new Response("hello");
    expect(await check({ apiKey: secret })).toMatchObject({ ok: false });
  });
});
