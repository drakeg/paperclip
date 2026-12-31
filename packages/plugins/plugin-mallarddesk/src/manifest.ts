import type { PaperclipPluginManifestV1 } from "@paperclipai/plugin-sdk";
import { PRIORITIES, STATUSES } from "./types.js";

/** Paperclip files settings, connections and ticket links under these two names and the `mallarddeskUrl` setting.
 * Installations from before 0.5.0 have older ones, which the server's `renamed-plugins.ts` changes at startup.
 * Changing a name again needs an entry there, or everyone is disconnected. */
export const PLUGIN_ID = "madmallard.mallarddesk";
export const APP_SLUG = "mallarddesk";
export const WEBHOOK_KEY = "changes";

const text = (description: string) => ({ type: "string", description });
const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const project_id = text("The project's MallardDesk number, from list_projects");
const ticket_id = text("The ticket's MallardDesk number");
const status = { type: "string", enum: [...STATUSES], description: "backlog, todo, doing (in progress) or done (closed)" };
const priority = { type: "string", enum: [...PRIORITIES] };

const manifest: PaperclipPluginManifestV1 = {
  id: PLUGIN_ID,
  apiVersion: 1,
  version: "0.6.1",
  displayName: "MallardDesk",
  description: "Projects, tickets and documentation in your own MallardDesk, for people and agents.",
  author: "Mad Mallard Solutions",
  categories: ["connector", "ui"],
  capabilities: ["companies.read", "issues.read", "issues.update", "events.subscribe", "events.emit", "jobs.schedule", "webhooks.receive", "plugin.state.read", "plugin.state.write", "secrets.read-ref", "connectors.provide", "instance.settings.register", "ui.sidebar.register", "ui.page.register", "ui.detailTab.register"],
  entrypoints: { worker: "./dist/worker.js", ui: "./dist/ui" },
  jobs: [{ jobKey: "check-linked-tickets", displayName: "Check linked tickets", description: "Picks up linked tickets closed or reopened in MallardDesk itself. Does nothing while no linked ticket is open.", schedule: "*/15 * * * *" }],
  webhooks: [{ endpointKey: WEBHOOK_KEY, displayName: "Changes in MallardDesk", description: "Signed messages from the connected MallardDesk, so a linked task follows its ticket at once." }],
  instanceConfigSchema: {
    type: "object",
    required: ["mallarddeskUrl"],
    properties: {
      mallarddeskUrl: { type: "string", title: "MallardDesk address", description: "Your hosted MallardDesk, for example https://mallarddesk.vercel.app." },
      apiToken: { type: "string", format: "secret-ref", title: "Connection", description: "Filled in for you when you press Connect on the MallardDesk page." },
      openUrl: { type: "string", title: "Address for your browser (optional)", description: "Only if your browser reaches MallardDesk at a different address than Paperclip does." },
      publicUrl: { type: "string", title: "Paperclip's public address (optional)", description: "The https:// address where the internet reaches this Paperclip. With it, MallardDesk tells Paperclip of changes at once. Without it, Paperclip looks every 15 minutes." },
    },
  },
  apps: [{
    schemaVersion: 1, slug: APP_SLUG, name: "MallardDesk",
    description: "Lets agents track projects, open and close tickets, and keep documentation.",
    categories: ["productivity"], branding: { logoUrl: "https://raw.githubusercontent.com/drakeg/paperclip/master/packages/plugins/plugin-mallarddesk/logo.svg" }, urlPatterns: [],
    methods: [{
      key: "default", transport: "plugin", auth: "none", ownershipModes: ["customer"], riskTier: "S2",
      whenToUse: "Track project work and documentation in MallardDesk.",
      guidanceMd: "Press Connect on the MallardDesk page first. Then install this connection for the agents that should use MallardDesk.",
      tools: { kind: "static", list: [
        { name: "list_projects", displayName: "List projects", risk: "read", description: "List MallardDesk projects with their open and closed ticket counts.", parametersSchema: object({}) },
        { name: "create_project", displayName: "Create project", risk: "write", description: "Create a project. An existing project with the same name is returned instead of a second one.", parametersSchema: object({ name: text("Project name") }, ["name"]) },
        { name: "list_tickets", displayName: "List tickets", risk: "read", description: "List a project's tickets. Without a status, closed tickets are left out.", parametersSchema: object({ project_id, status }, ["project_id"]) },
        { name: "read_ticket", displayName: "Read ticket", risk: "read", description: "Read one ticket in full.", parametersSchema: object({ ticket_id }, ["ticket_id"]) },
        { name: "open_ticket", displayName: "Open ticket", risk: "write", description: "Open a ticket for work that should be tracked in a project. Check list_tickets first so you don't open a second one.",
          parametersSchema: object({ project_id, title: text("What needs doing"), description: text("Details and how to tell it is done"), status, priority, paperclip_ticket: text("The Paperclip task this belongs to, for example MAD-12. The two then open and close together, and asking again returns the same ticket.") }, ["project_id", "title"]) },
        { name: "update_ticket", displayName: "Update or close ticket", risk: "write", description: "Change a ticket. Set status to doing when you start and done to close it. A ticket linked to a Paperclip task closes when that task does.", parametersSchema: object({ ticket_id, title: text("New title"), description: text("New description; replaces the old one"), status, priority }, ["ticket_id"]) },
        { name: "list_docs", displayName: "List documents", risk: "read", description: "List a project's documents.", parametersSchema: object({ project_id }, ["project_id"]) },
        { name: "read_doc", displayName: "Read document", risk: "read", description: "Read one document. Returns the version you need to change it.", parametersSchema: object({ project_id, doc_id: text("The document's MallardDesk number") }, ["project_id", "doc_id"]) },
        { name: "write_doc", displayName: "Write document", risk: "write", description: "Create a document, or replace one when you give doc_id and the version you read. Every version is kept. Never include passwords or keys.",
          parametersSchema: object({ project_id, title: text("Document title"), body: text("The whole document, as plain text or Markdown"), doc_id: text("Only when changing a document"), version: { type: "integer", description: "The version you read; needed with doc_id" } }, ["project_id", "title", "body"]) },
      ] },
    }],
  }],
  ui: { slots: [
    { type: "sidebar", id: "mallarddesk-sidebar", displayName: "MallardDesk", exportName: "SidebarLink", order: 31 },
    { type: "page", id: "mallarddesk-page", displayName: "MallardDesk", exportName: "MallardDeskPage", routePath: "mallarddesk" },
    // The page's address before the rename, for bookmarks and approvals already under way.
    { type: "page", id: "mallarddesk-former-page", displayName: "MallardDesk", exportName: "MallardDeskPage", routePath: "workstead" },
    { type: "taskDetailView", id: "mallarddesk-task", displayName: "MallardDesk ticket", exportName: "TaskTicket", entityTypes: ["issue"] },
  ] },
};

export default manifest;
