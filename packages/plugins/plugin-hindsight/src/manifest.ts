import type { PaperclipPluginManifestV1 } from "@paperclipai/plugin-sdk";

export const PLUGIN_ID = "madmallard.hindsight";
export const APP_SLUG = "hindsight";

const manifest: PaperclipPluginManifestV1 = {
  id: PLUGIN_ID,
  apiVersion: 1,
  version: "0.1.0",
  displayName: "Hindsight Memory",
  description: "Shared memory for your agents, backed by your own Hindsight service: charts, a topic map, search, and tools agents can use.",
  author: "Mad Mallard Solutions",
  categories: ["connector", "ui"],
  capabilities: ["companies.read", "projects.read", "agents.read", "secrets.read-ref", "connectors.provide", "instance.settings.register", "ui.sidebar.register", "ui.page.register"],
  entrypoints: { worker: "./dist/worker.js", ui: "./dist/ui" },
  instanceConfigSchema: {
    type: "object",
    required: ["hindsightUrl"],
    properties: {
      hindsightUrl: { type: "string", title: "Hindsight address", description: "The Hindsight API address, as Paperclip's server reaches it. With both in Docker on one computer, use http://host.docker.internal:8888." },
      consoleUrl: { type: "string", title: "Hindsight console address (optional)", description: "Adds an Open Hindsight button. Use an address that works in your browser, for example http://localhost:9999." },
      apiKey: { type: "string", format: "secret-ref", title: "API key (optional)", description: "Only if your Hindsight service asks for one." },
      bankPrefix: { type: "string", title: "Memory name prefix (optional)", description: "Starts the name of every memory bank. Defaults to the company's ticket prefix in lower case." },
    },
  },
  apps: [{
    schemaVersion: 1, slug: APP_SLUG, name: "Hindsight Memory",
    description: "Lets agents search what the company remembers and save what they learn.",
    categories: ["ai", "data"], branding: { logoUrl: "https://raw.githubusercontent.com/drakeg/paperclip/master/packages/plugins/plugin-hindsight/logo.svg" }, urlPatterns: [],
    methods: [{
      key: "default", transport: "plugin", auth: "none", ownershipModes: ["customer"], riskTier: "S2",
      whenToUse: "Search or save company memory in Hindsight.",
      guidanceMd: "Set the Hindsight address in the app's settings first. Then install this connection for the agents that should use memory.",
      tools: { kind: "static", list: [
        { name: "search_memory", displayName: "Search memory", risk: "read", timeoutMs: 45_000,
          description: "Search what the company, its projects and you remember, and the shared documents. Use it before starting work that may have been done before.",
          parametersSchema: { type: "object", properties: { query: { type: "string", description: "What to look for, in plain words" } }, required: ["query"], additionalProperties: false } },
        { name: "save_memory", displayName: "Save memory", risk: "write",
          description: "Save one verified decision or lesson worth remembering. Never save passwords, keys or guesses. It can be found after a minute or two.",
          parametersSchema: { type: "object", properties: { text: { type: "string", description: "One clear fact that makes sense on its own" },
            share_with: { type: "string", enum: ["me", "project"], description: "me: only you use it. project: everyone on this run's project uses it. Defaults to me." } }, required: ["text"], additionalProperties: false } },
      ] },
    }],
  }],
  ui: { slots: [
    { type: "sidebar", id: "hindsight-sidebar", displayName: "Memory", exportName: "SidebarLink", order: 30 },
    { type: "page", id: "hindsight-page", displayName: "Memory", exportName: "MemoryPage", routePath: "hindsight" },
  ] },
};

export default manifest;
