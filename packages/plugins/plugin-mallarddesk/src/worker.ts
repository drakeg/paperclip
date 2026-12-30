import { definePlugin, runWorker, type EnvSecretRefBinding, type PluginContext, type ToolRunContext } from "@paperclipai/plugin-sdk";
import { connections } from "./connect.js";
import { links, type Links } from "./links.js";
import { APP_SLUG, PLUGIN_ID } from "./manifest.js";
import { STATUS_LABEL, type Doc, type Overview, type Ticket } from "./types.js";
import { signingSecret, updates } from "./updates.js";
import { recordId, ticketChange, mallardDesk, webAddress, MallardDeskError, type MallardDesk } from "./mallarddesk.js";

type Params = Record<string, unknown>;
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const SECRET = /bearer\s+\S{8}|api[_ -]?key\s*[:=]\s*\S{8}|password\s*[:=]\s*\S|-----BEGIN |gh[pousr]_[A-Za-z0-9]{10}|\bsk-[A-Za-z0-9]{10}/i;
const KEY_MS = 60_000;
const line = (ticket: Ticket) => `#${ticket.id} [${STATUS_LABEL[ticket.status]}${ticket.priority === "normal" ? "" : `, ${ticket.priority} priority`}] ${ticket.title}`;

export function createPlugin(request: typeof fetch = fetch) {
  const connect = connections(request);
  /** Paperclip limits how often an app may read a secret, and one agent run makes many calls. So a key is kept in memory for a
   * minute. It is forgotten as soon as MallardDesk refuses it, so a new connection works at once. */
  const keys = new Map<string, { reference: string; token: string; until: number }>();
  async function key(ctx: PluginContext, companyId: string, binding: EnvSecretRefBinding): Promise<string> {
    const reference = JSON.stringify(binding), kept = keys.get(companyId);
    if (kept && kept.reference === reference && kept.until > Date.now()) return kept.token;
    keys.delete(companyId);
    const token = await ctx.secrets.resolve(binding, { companyId, configPath: "apiToken" });
    keys.set(companyId, { reference, token, until: Date.now() + KEY_MS });
    return token;
  }
  async function open(ctx: PluginContext, companyId: string): Promise<{ service: MallardDesk; secret: string; address: string; openUrl: string | null } | null> {
    // The host refuses this read for any company the caller cannot use.
    if (!companyId || !await ctx.companies.get(companyId)) throw new Error("Open this page from a company");
    const config = await ctx.config.get(companyId);
    const url = webAddress(config.mallarddeskUrl);
    if (!url || !config.apiToken) return null;
    const token = await key(ctx, companyId, config.apiToken as EnvSecretRefBinding);
    const watched = (async (input, init) => {
      const response = await request(input, init);
      if (response.status === 401) keys.delete(companyId);
      return response;
    }) as typeof fetch;
    return { service: mallardDesk(url, token, watched), secret: signingSecret(token), address: url, openUrl: webAddress(config.openUrl) ?? url };
  }
  async function board(ctx: PluginContext, params: Params) {
    const found = await open(ctx, text(params.companyId));
    if (!found) throw new Error("Connect MallardDesk first");
    return found.service;
  }

  const tools: Record<string, (service: MallardDesk, input: Params, linked: Links, companyId: string) => Promise<string>> = {
    async list_projects(service) {
      const { projects } = await service.projects();
      return projects.map((project) => `#${project.id} ${project.name}: ${project.tasks.backlog + project.tasks.todo + project.tasks.doing} open, ${project.tasks.done} closed, ${project.pages} documents`).join("\n") || "No projects yet.";
    },
    async create_project(service, input) { const project = await service.createProject(text(input.name)); return `Project #${project.id} ${project.name} is ready.`; },
    async list_tickets(service, input) {
      const { status } = ticketChange(input.status === undefined ? {} : { status: input.status });
      const tickets = (await service.tickets(recordId(input.project_id, "project_id"), status)).filter((ticket) => status || ticket.status !== "done");
      return tickets.map(line).join("\n") || "No tickets.";
    },
    async read_ticket(service, input) {
      const ticket = await service.ticket(recordId(input.ticket_id, "ticket_id"));
      const linked = ticket.references.map((reference) => `${reference.provider} ${reference.external_id}`).join(", ");
      return `${line(ticket)}\nProject #${ticket.project_id}${linked ? `\nLinked to ${linked}` : ""}\n\n${ticket.description || "No description."}`;
    },
    async open_ticket(service, input, linked, companyId) {
      const project = recordId(input.project_id, "project_id"), change = ticketChange(input), task = text(input.paperclip_ticket);
      const { item, replayed } = task ? await linked.open(companyId, service, task, project, change) : await service.createTicket(project, change);
      return `${replayed ? "Already open" : "Opened"}: ${line(item)}`;
    },
    async update_ticket(service, input, linked, companyId) {
      const id = recordId(input.ticket_id, "ticket_id"), change = ticketChange(input);
      if (change.status) await linked.agentMayMove(companyId, await service.ticket(id), change.status);
      return `Updated: ${line(await service.updateTicket(id, change))}`;
    },
    async list_docs(service, input) {
      const docs = await service.docs(recordId(input.project_id, "project_id"));
      return docs.map((doc) => `#${doc.id} ${doc.title}`).join("\n") || "No documents.";
    },
    async read_doc(service, input) {
      const doc = await service.doc(recordId(input.project_id, "project_id"), recordId(input.doc_id, "doc_id"));
      return `#${doc.id} ${doc.title} (version ${doc.version})\n\n${doc.body}`;
    },
    async write_doc(service, input) {
      const projectId = recordId(input.project_id, "project_id"), title = text(input.title), body = typeof input.body === "string" ? input.body : "";
      if (SECRET.test(body)) throw new MallardDeskError("This looks like it contains a password or key. Leave it out");
      if (input.doc_id === undefined || input.doc_id === "") { const doc = await service.createDoc(projectId, title, body); return `Created document #${doc.id} ${doc.title}.`; }
      if (!Number.isInteger(input.version)) throw new MallardDeskError("Read the document first, then send the version you read");
      const doc = await service.updateDoc(projectId, recordId(input.doc_id, "doc_id"), { title, body, version: input.version as number });
      return `Saved document #${doc.id} ${doc.title} as version ${doc.version}.`;
    },
  };

  let told: ReturnType<typeof updates> | null = null;
  return definePlugin({
    async onWebhook(input) {
      if (!told) throw new Error("Starting. Try again in a minute");
      await told.receive(input);
    },
    async setup(ctx) {
      const linked = links(ctx, async (companyId) => (await open(ctx, companyId))?.service ?? null);
      /** Paperclip ties what an app may do to one company at a time. A message from outside and a scheduled job come without a
       * company, and for 15 minutes after any task event Paperclip then refuses most calls. So both only pass the work on as
       * an event of this app, which does carry the company. */
      const news = told = updates(ctx, (companyId) => open(ctx, companyId), (companyId, tickets) => ctx.events.emit("tickets-changed", companyId, { tickets }));
      const companies = new Set<string>();
      const quietly = (what: string, companyId: string, work: () => Promise<unknown>) => work().catch((error: unknown) => ctx.logger.warn(what, { companyId, reason: error instanceof Error ? error.message : "unknown" }));
      ctx.events.on(`plugin.${PLUGIN_ID}.tickets-changed`, async ({ companyId, payload }) => {
        const found = await open(ctx, companyId), tickets = (payload as { tickets?: unknown } | null)?.tickets;
        if (found && Array.isArray(tickets)) await quietly("A change from MallardDesk will be picked up later", companyId, () => linked.ticketsChanged(companyId, found.service, tickets.map(String)));
      });
      ctx.events.on(`plugin.${PLUGIN_ID}.check`, async ({ companyId }) => {
        const found = await open(ctx, companyId);
        if (!found) return;
        await quietly("Couldn't ask MallardDesk for changes", companyId, () => news.arrange(companyId, found));
        await quietly("Couldn't check linked tickets", companyId, () => linked.check(companyId));
      });
      ctx.events.on("issue.updated", async (event) => { companies.add(event.companyId); if (event.entityId) await linked.taskChanged(event.companyId, event.entityId); });
      // Asked while nothing else runs yet, because later the list may be refused.
      const list = async () => { for (const { id } of await ctx.companies.list()) companies.add(id); };
      await list().catch(() => {});
      ctx.jobs.register("check-linked-tickets", async () => {
        await list().catch(() => {});
        for (const id of companies) await quietly("Couldn't check linked tickets", id, () => ctx.events.emit("check", id, {}));
      });
      ctx.data.register("task-ticket", async (params) => {
        const companyId = text(params.companyId);
        const connected = Boolean(await open(ctx, companyId));
        return { connected, ...await linked.show(companyId, text(params.issueId)) };
      });
      ctx.data.register("overview", async (params): Promise<Overview> => {
        const found = await open(ctx, text(params.companyId));
        companies.add(text(params.companyId));
        if (!found) return { configured: false, available: false, reason: null, needsConnect: true, address: webAddress((await ctx.config.get(text(params.companyId))).mallarddeskUrl), openUrl: null, space: null, projects: [] };
        try {
          const projects = await found.service.projects();
          const updates = await news.arrange(text(params.companyId), found, true);
          return { configured: true, available: true, reason: null, needsConnect: false, address: null, openUrl: found.openUrl, ...projects, updates };
        }
        catch (error) {
          if (!(error instanceof MallardDeskError)) throw error;
          const reason = error.status === 404 ? "This MallardDesk is too old for the app. Update MallardDesk, then try again." : error.message;
          ctx.logger.warn("MallardDesk overview failed", { reason });
          return { configured: true, available: false, reason, needsConnect: error.status === 401, address: found.address, openUrl: found.openUrl, space: null, projects: [] };
        }
      });
      ctx.data.register("tickets", async (params): Promise<Ticket[]> => {
        if (!params.project) return [];
        const service = await board(ctx, params), tickets = await service.tickets(recordId(params.project, "Project"));
        await linked.ticketsSeen(text(params.companyId), service, tickets);
        return tickets;
      });
      ctx.data.register("docs", async (params): Promise<Doc[]> => params.project ? (await board(ctx, params)).docs(recordId(params.project, "Project")) : []);

      const action = (key: string, work: (service: MallardDesk, params: Params) => Promise<unknown>) => ctx.actions.register(key, async (params, { actor }) => {
        if (actor.type !== "user") throw new Error("Only a person can do this here");
        return work(await board(ctx, params), params);
      });
      ctx.actions.register("start-connect", async (params, { actor }) => {
        if (actor.type !== "user" || !actor.userId) throw new Error("Only a person can do this here");
        return connect.start({ address: params.address, returnTo: params.returnTo, companyId: text(params.companyId), userId: actor.userId });
      });
      // The page hands the result straight to Paperclip's secret store; the app keeps no copy.
      ctx.actions.register("finish-connect", async (params, { actor }) => {
        if (actor.type !== "user" || !actor.userId) throw new Error("Only a person can do this here");
        return connect.finish({ state: text(params.state), code: text(params.code), companyId: text(params.companyId), userId: actor.userId });
      });
      action("disconnect", async (service, params) => {
        // An already ended connection is as disconnected as it gets.
        await service.disconnect().catch((error: unknown) => { if (!(error instanceof MallardDeskError && error.status === 401)) throw error; });
        await news.forget(text(params.companyId));
        return { disconnected: true };
      });
      action("create-project", (service, params) => service.createProject(text(params.name)));
      action("create-ticket", async (service, params) => (await service.createTicket(recordId(params.project, "Project"), ticketChange(params.change as Params ?? {}))).item);
      action("update-ticket", async (service, params) => {
        const ticket = await service.updateTicket(recordId(params.ticket, "Ticket"), ticketChange(params.change as Params ?? {}), text(params.seen) || undefined);
        await linked.ticketsSeen(text(params.companyId), service, [ticket]);
        return ticket;
      });
      action("open-task-ticket", async (service, params) => (await linked.open(text(params.companyId), service, params.issueId, recordId(params.project, "Project"))).item);
      action("link-ticket", (service, params) => linked.link(text(params.companyId), service, params.issueId, text(params.ticket).replace(/^#/, "")));
      action("unlink-ticket", async (service, params) => { await linked.unlink(text(params.companyId), service, params.issueId); return { unlinked: true }; });
      action("save-doc", (service, params) => {
        const project = recordId(params.project, "Project"), title = text(params.title), body = typeof params.body === "string" ? params.body : "";
        return params.doc ? service.updateDoc(project, recordId(params.doc, "Document"), { title, body, version: Number(params.version) }) : service.createDoc(project, title, body);
      });

      for (const [name, tool] of Object.entries(tools)) ctx.connectors.register(APP_SLUG, name, async (params, run: ToolRunContext) => {
        try {
          const found = await open(ctx, run.companyId);
          return found ? { content: await tool(found.service, (params ?? {}) as Params, linked, run.companyId) } : { error: "MallardDesk is not set up. Carry on without it." };
        } catch (error) {
          if (error instanceof MallardDeskError) return { error: error.message };
          throw error;
        }
      });
    },
    async onHealth() { return { status: "ok" }; },
    async onConfigChanged() { /* Settings are read on every call. */ },
    async onValidateConfig(config) {
      const url = webAddress(config.mallarddeskUrl);
      if (!url) return { ok: false, errors: ["Enter the MallardDesk address, starting with http:// or https://."] };
      if (text(config.openUrl) && !webAddress(config.openUrl)) return { ok: false, errors: ["The browser address must start with http:// or https://."] };
      try {
        // Without a connection, MallardDesk's own API answers 401. The page checks the connection itself.
        const response = await request(`${url}/api/v1/projects/`, { redirect: "manual", signal: AbortSignal.timeout(8_000) });
        if (response.status === 401) return { ok: true };
        if (response.status >= 300 && response.status < 400) return { ok: false, errors: ["That MallardDesk isn't finished being set up, or the address redirects. Open it in your browser first."] };
        return { ok: false, errors: [response.status === 404 ? "That address answered, but its MallardDesk has no projects API. Update MallardDesk first." : `That address answered, but not like MallardDesk (${response.status}).`] };
      } catch { return { ok: false, errors: ["MallardDesk didn't answer at that address. Check that it opens in your browser. If both run in Docker on one computer, use http://host.docker.internal and its port."] }; }
    },
  });
}

const plugin = createPlugin();
export default plugin;
runWorker(plugin, import.meta.url);
