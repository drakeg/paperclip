import { definePlugin, runWorker, type EnvSecretRefBinding, type PluginContext, type ToolRunContext } from "@paperclipai/plugin-sdk";
import { callTool, CreatorDeskError, CreatorDeskUnavailable, deskAddress } from "./creator-desk.js";
import { APP_SLUG, READ_NAMES } from "./manifest.js";
import type { Overview, Proposal } from "./types.js";

/** Every read is listed in Creator Desk's activity, so opening the page again soon reuses the last answer. */
const FRESH_MS = 60_000;
const KEPT_PROPOSALS = 50;
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const record = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
function companyOf(params: Record<string, unknown>): string {
  const id = text(params.companyId);
  if (!id) throw new Error("Open this page from a company");
  return id;
}

export function createPlugin(request: typeof fetch = fetch, now: () => number = Date.now) {
  const saved = new Map<string, { at: number; source: string; data: NonNullable<Overview["data"]> }>();
  let writing: Promise<unknown> = Promise.resolve();

  async function settings(ctx: PluginContext, companyId: string) {
    // The host refuses this for any company the caller cannot use.
    if (!await ctx.companies.get(companyId)) throw new Error("Company not found");
    const config = await ctx.config.get(companyId);
    if (!config.apiKey) return null;
    const address = deskAddress(config.address);
    if (!address) throw new CreatorDeskUnavailable("The Creator Desk address must be on this computer");
    const key = await ctx.secrets.resolve(config.apiKey as EnvSecretRefBinding, { companyId, configPath: "apiKey" });
    return key ? { address, key } : null;
  }
  const proposalsKey = (companyId: string) => ({ scopeKind: "company" as const, scopeId: companyId, stateKey: "proposals" });
  const proposals = async (ctx: PluginContext, companyId: string) => await ctx.state.get(proposalsKey(companyId)) as Proposal[] | null ?? [];
  /** One at a time, so two agents finishing together are both kept. */
  function remember(ctx: PluginContext, companyId: string, proposal: Proposal) {
    const next = writing.then(async () =>
      ctx.state.set(proposalsKey(companyId), [proposal, ...await proposals(ctx, companyId)].slice(0, KEPT_PROPOSALS)));
    writing = next.catch(() => {});
    return next;
  }

  async function overview(ctx: PluginContext, companyId: string, again: boolean): Promise<Overview> {
    const empty = { proposals: await proposals(ctx, companyId), readAt: null, data: null };
    let found;
    try {
      found = await settings(ctx, companyId);
      if (!found) return { ...empty, configured: false, problem: null };
      const source = `${found.address} ${found.key}`, last = saved.get(companyId);
      if (!again && last && last.source === source && now() - last.at < FRESH_MS)
        return { ...empty, configured: true, problem: null, readAt: new Date(last.at).toISOString(), data: last.data };
      const call = <T>(name: string, input: unknown) => callTool<T>(found!, name, input, request);
      // The first answer shows whether the key and channel work, before the rest are asked for.
      const { channel, connected } = await call<{ channel: NonNullable<Overview["data"]>["channel"]; connected: boolean }>("get_channel", {});
      type Data = NonNullable<Overview["data"]>;
      const [review, asked, changes, ideas] = await Promise.all([call<Data["review"]>("videos_to_review", { limit: 6 }),
        call<Data["asked"]>("comment_insights", { limit: 6 }), call<Data["changes"]>("competitor_changes", { limit: 6 }), call<Data["ideas"]>("list_ideas", { limit: 6 })]);
      const data = { channel, connected, review, asked, changes, ideas }, at = now();
      saved.set(companyId, { at, source, data });
      return { ...empty, configured: true, problem: null, readAt: new Date(at).toISOString(), data };
    } catch (error) {
      if (!(error instanceof CreatorDeskError)) throw error;
      ctx.logger.warn("Creator Desk could not be read", { reason: error.message });
      return { ...empty, configured: true, problem: error.message };
    }
  }

  async function forAgent(ctx: PluginContext, name: string, params: unknown, run: ToolRunContext) {
    try {
      const found = await settings(ctx, run.companyId);
      if (!found) return { error: "Creator Desk is not set up. Carry on without it." };
      const input = { ...record(params) };
      if (READ_NAMES.includes(name)) return { content: JSON.stringify(await callTool(found, name, input, request)) };
      // Creator Desk sees one key for the whole company, so the agent's name goes into what it leaves.
      const agent = (await ctx.agents.get(run.agentId, run.companyId))?.name ?? "An agent";
      const draft = name === "propose_video_draft";
      if (draft) input.label = `${agent.split(/\s+/)[0]!.slice(0, 10)}: ${text(input.label)}`.slice(0, 20).trim();
      else input.notes = `From ${agent} in Paperclip.${text(input.notes) ? `\n\n${text(input.notes)}` : ""}`.slice(0, 1800);
      const result = await callTool(found, name, input, request);
      saved.delete(run.companyId);
      const videoId = draft ? text(input.videoId) : null;
      await remember(ctx, run.companyId, { agent, kind: draft ? "draft" : "idea", videoId, at: new Date(now()).toISOString(),
        title: (text(input.title) || (draft ? `New ${[input.description !== undefined && "description", input.tags !== undefined && "tags"].filter(Boolean).join(" and ")}` : "Idea")).slice(0, 160) })
        // The suggestion is already saved in Creator Desk. An error here would make the agent send it twice.
        .catch((error) => ctx.logger.warn("A suggestion could not be listed on the page", { reason: String(error) }));
      return { content: JSON.stringify(result) };
    } catch (error) {
      if (error instanceof CreatorDeskUnavailable) return { error: `${error.message}. Carry on without it and do not retry in this run.` };
      if (error instanceof CreatorDeskError) return { error: `${error.message}.` };
      throw error;
    }
  }

  return definePlugin({
    async setup(ctx) {
      ctx.data.register("overview", async (params) => overview(ctx, companyOf(params), Number(params.again) > 0));
      for (const name of [...READ_NAMES, "propose_idea", "propose_video_draft"])
        ctx.connectors.register(APP_SLUG, name, async (params, run) => forAgent(ctx, name, params, run));
    },
    async onHealth() { return { status: "ok" }; },
    async onConfigChanged() { saved.clear(); },
    async onValidateConfig(config) {
      if (!config.apiKey) return { ok: false, errors: ["Add the key from Creator Desk."] };
      const address = deskAddress(config.address);
      if (!address) return { ok: false, errors: ["Use http://127.0.0.1:47821, or http://host.docker.internal:47821 if Paperclip runs in Docker."] };
      try {
        // No key is sent, so an answer of 401 is the right one.
        const response = await request(`${address}/v1/tools`, { redirect: "error", signal: AbortSignal.timeout(8_000) });
        if (response.status === 401) return { ok: true, warnings: ["Creator Desk answered. Save, then open the Creator Desk page to check the key."] };
        return { ok: false, errors: ["Something answered at that address, but not like Creator Desk."] };
      } catch {
        return { ok: false, errors: ["Creator Desk didn't answer. Open it on this computer and turn on access under Settings, then AI agents. If Paperclip runs in Docker, use http://host.docker.internal:47821."] };
      }
    },
  });
}

const plugin = createPlugin();
export default plugin;
runWorker(plugin, import.meta.url);
