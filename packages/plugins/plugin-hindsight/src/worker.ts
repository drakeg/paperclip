import { definePlugin, runWorker, type EnvSecretRefBinding, type PluginContext, type ToolRunContext } from "@paperclipai/plugin-sdk";
import { hindsight, HindsightError, HindsightUnavailable, webAddress, type Reader, type Settings } from "./hindsight.js";
import { APP_SLUG } from "./manifest.js";
import type { MemoryOverview } from "./types.js";

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
function companyOf(params: Record<string, unknown>): string {
  const id = text(params.companyId);
  if (!id) throw new Error("Open this page from a company");
  return id;
}

export function createPlugin(request: typeof fetch = fetch) {
  let current: PluginContext | null = null;

  async function settings(ctx: PluginContext, companyId: string): Promise<Settings | null> {
    const config = await ctx.config.get(companyId);
    const url = webAddress(config.hindsightUrl);
    if (!url) return null;
    const apiKey = config.apiKey ? await ctx.secrets.resolve(config.apiKey as EnvSecretRefBinding, { companyId, configPath: "apiKey" }) : null;
    return { url, consoleUrl: webAddress(config.consoleUrl), bankPrefix: text(config.bankPrefix) || null, apiKey };
  }

  async function open(ctx: PluginContext, companyId: string, reader: Reader) {
    // The host refuses these reads for any company the caller cannot use.
    const [company, agents, projects, found] = await Promise.all([ctx.companies.get(companyId), ctx.agents.list({ companyId, limit: 500 }),
      ctx.projects.list({ companyId, limit: 500 }), settings(ctx, companyId)]);
    if (!company) throw new Error("Company not found");
    if (!found) return null;
    return hindsight(found, { prefix: company.issuePrefix, agents: agents.filter((agent) => agent.status !== "terminated"),
      projects: projects.filter((project) => !project.archivedAt) }, reader, request);
  }
  async function board(ctx: PluginContext, params: Record<string, unknown>) {
    const service = await open(ctx, companyOf(params), { kind: "board" });
    if (!service) throw new Error("Add the Hindsight address in the app's settings first");
    return service;
  }
  async function forAgent(ctx: PluginContext, run: ToolRunContext, work: (service: NonNullable<Awaited<ReturnType<typeof open>>>) => Promise<string>) {
    try {
      const service = await open(ctx, run.companyId, { kind: "agent", agentId: run.agentId });
      return service ? { content: await work(service) } : { error: "Memory is not set up. Carry on without it." };
    } catch (error) {
      if (error instanceof HindsightError) return { error: `${error.message}. Carry on without it.` };
      throw error;
    }
  }

  return definePlugin({
    async setup(ctx) {
      current = ctx;
      ctx.data.register("overview", async (params): Promise<MemoryOverview> => {
        const service = await open(ctx, companyOf(params), { kind: "board" });
        if (!service) return { configured: false, available: false, consoleUrl: null, spaces: [] };
        try { return await service.overview(); }
        catch (error) {
          if (!(error instanceof HindsightUnavailable)) throw error;
          ctx.logger.warn("Hindsight did not answer", { reason: error.message });
          return { configured: true, available: false, consoleUrl: null, spaces: [] };
        }
      });
      ctx.data.register("insights", async (params) => (await board(ctx, params)).insights());
      ctx.data.register("items", async (params) => (await board(ctx, params)).list(text(params.space), Math.max(0, Math.trunc(Number(params.offset) || 0))));
      ctx.data.register("search", async (params) => {
        const query = text(params.query).slice(0, 500);
        return query ? (await board(ctx, params)).search(query) : { items: [], total: 0 };
      });
      const person = (type: string) => { if (type !== "user") throw new Error("Only a person can do this here"); };
      ctx.actions.register("save", async (params, { actor }) => {
        person(actor.type);
        await (await board(ctx, params)).save(text(params.space), text(params.text), "Saved by a person in Paperclip");
        return { saved: true };
      });
      ctx.actions.register("forget", async (params, { actor }) => {
        person(actor.type);
        await (await board(ctx, params)).forget(text(params.space), text(params.item));
        return { forgotten: true };
      });
      ctx.connectors.register(APP_SLUG, "search_memory", async (params, run) => forAgent(ctx, run, async (service) => {
        const query = text((params as Record<string, unknown>).query).slice(0, 500);
        if (!query) throw new HindsightError("Say what to look for");
        const { items } = await service.search(query);
        return items.length ? items.map((item) => `- [${item.spaceName}] ${item.text}`).join("\n") : "Nothing found.";
      }));
      ctx.connectors.register(APP_SLUG, "save_memory", async (params, run) => forAgent(ctx, run, async (service) => {
        const input = params as Record<string, unknown>;
        if (input.share_with === "project" && !run.projectId) throw new HindsightError("This run has no project to share with");
        await service.save(input.share_with === "project" ? `project:${run.projectId}` : `agent:${run.agentId}`, text(input.text), "Saved by an agent in Paperclip");
        return "Saved. It can be found in a minute or two.";
      }));
    },
    async onHealth() { return { status: "ok" }; },
    async onConfigChanged() { /* Settings are read on every call. */ },
    async onValidateConfig(config) {
      const url = webAddress(config.hindsightUrl);
      if (!url) return { ok: false, errors: ["Enter the Hindsight address, starting with http:// or https://."] };
      if (text(config.consoleUrl) && !webAddress(config.consoleUrl)) return { ok: false, errors: ["The console address must start with http:// or https://."] };
      try {
        const response = await request(`${url}/v1/default/banks`, { redirect: "error", signal: AbortSignal.timeout(8_000) });
        if (response.ok) return { ok: true };
        if (config.apiKey && [401, 403].includes(response.status)) return { ok: true, warnings: ["Hindsight answered and asks for a key. Save, then open the Memory page to check the key."] };
        return { ok: false, errors: [`That address answered, but not like Hindsight (${response.status}).`] };
      } catch (error) {
        current?.logger.warn("Hindsight connection test failed", { reason: String(error) });
        return { ok: false, errors: ["Hindsight didn't answer at that address. If Paperclip runs in Docker, localhost means Paperclip's own container; try http://host.docker.internal:8888."] };
      }
    },
  });
}

const plugin = createPlugin();
export default plugin;
runWorker(plugin, import.meta.url);
