import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  companies, createDb, pluginConfig, pluginState, plugins, toolApplications, toolConnections, toolPolicies,
} from "@paperclipai/db";
import { pluginAppSlug, type PaperclipPluginManifestV1 } from "@paperclipai/shared";
import { PLUGIN_RENAMES, renameInstalledPlugins } from "../services/renamed-plugins.js";
import { connectionToolNamespace } from "../services/tool-gateway.js";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";

const { from, to } = PLUGIN_RENAMES[0]!;
const support = await getEmbeddedPostgresTestSupport();
(support.supported ? describe : describe.skip)("renamed plugins", () => {
  let db: ReturnType<typeof createDb>;
  let temp: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
  let root: string;
  beforeAll(async () => { temp = await startEmbeddedPostgresTestDatabase("paperclip-renamed-plugins-"); db = createDb(temp.connectionString); }, 60_000);
  afterAll(async () => { await temp?.cleanup(); });
  beforeEach(async () => {
    await db.delete(toolPolicies); await db.delete(toolConnections); await db.delete(toolApplications); await db.delete(plugins); await db.delete(companies);
    root = await mkdtemp(join(tmpdir(), "renamed-plugins-"));
    return () => rm(root, { recursive: true, force: true });
  });

  async function build(id: string | null = to.pluginKey) {
    await mkdir(join(root, to.folder, "dist"), { recursive: true });
    await writeFile(join(root, to.folder, "package.json"), JSON.stringify({ name: to.packageName, paperclipPlugin: { manifest: "./dist/manifest.js" } }));
    if (id) await writeFile(join(root, to.folder, "dist/manifest.js"), `export default { id: ${JSON.stringify(id)} };`);
  }
  async function installed(status: "ready" | "error" | "disabled" = "ready") {
    const companyId = randomUUID(), pluginId = randomUUID(), applicationId = randomUUID(), connectionId = randomUUID();
    const slug = pluginAppSlug(from.pluginKey, from.appSlug), applicationKey = `app-gallery:${slug}:${randomUUID()}`;
    await db.insert(companies).values({ id: companyId, name: "Mallard", issuePrefix: `R${companyId.slice(0, 6)}` });
    await db.insert(plugins).values({ id: pluginId, pluginKey: from.pluginKey, packageName: from.packageName, packagePath: join(root, from.folder), version: "0.4.0", status, lastError: status === "error" ? "Package root not found" : null,
      manifestJson: { id: from.pluginKey, displayName: "MallardDesk" } as unknown as PaperclipPluginManifestV1 });
    await db.insert(pluginConfig).values({ pluginId, companyId, configJson: { worksteadUrl: "https://workstead.example", apiToken: { type: "secret_ref", secretId: randomUUID(), version: "latest" } } });
    await db.insert(pluginState).values({ pluginId, scopeKind: "company", scopeId: companyId, stateKey: "linked-tickets", valueJson: { open: ["1"] } });
    await db.insert(toolApplications).values({ id: applicationId, companyId, applicationKey, name: "MallardDesk", type: "paperclip_plugin", metadata: { galleryKey: slug, sourceTemplateKey: slug } });
    const config = { sourceTemplateKey: slug, connectionMethodKey: "default", settings: {} };
    await db.insert(toolConnections).values({ id: connectionId, companyId, applicationId, name: "MallardDesk", uid: `${applicationKey}/mallarddesk`, transport: "plugin", status: "active", config, transportConfig: config });
    const name = (key: string | null, c: Record<string, unknown>) => connectionToolNamespace({ connectionId, transport: "plugin", connectionName: "MallardDesk", config: c, applicationKey: key, applicationName: "MallardDesk" });
    await db.insert(toolPolicies).values({ companyId, name: "Ask first", policyType: "require_approval", selectors: { toolNames: [`${name(applicationKey, config)}:write-doc`, "other:tool"] } });
    return { pluginId, applicationId, connectionId, name };
  }
  const plugin = async (id: string) => (await db.select().from(plugins).where(eq(plugins.id, id)))[0]!;

  it("moves the plugin with its settings, connection and tool rules, once", async () => {
    const ids = await installed();
    await build();
    expect(await renameInstalledPlugins(db)).toBe(1);
    expect(await plugin(ids.pluginId)).toMatchObject({ pluginKey: to.pluginKey, packageName: to.packageName, packagePath: join(root, to.folder), status: "ready", manifestJson: { id: to.pluginKey } });
    const [config] = await db.select().from(pluginConfig);
    expect(Object.keys(config!.configJson).sort()).toEqual(["apiToken", "mallarddeskUrl"]);
    // Only the setting's name changes, never what someone typed.
    expect(config!.configJson.mallarddeskUrl).toBe("https://workstead.example");
    expect((await db.select().from(pluginState))[0]!.pluginId).toBe(ids.pluginId);
    const slug = pluginAppSlug(to.pluginKey, to.appSlug);
    const [application] = await db.select().from(toolApplications), [connection] = await db.select().from(toolConnections);
    expect(application).toMatchObject({ id: ids.applicationId, metadata: { galleryKey: slug, sourceTemplateKey: slug } });
    expect(application!.applicationKey).toContain(`app-gallery:${slug}:`);
    expect(connection).toMatchObject({ id: ids.connectionId, status: "active", uid: `${application!.applicationKey}/mallarddesk`, config: { sourceTemplateKey: slug }, transportConfig: { sourceTemplateKey: slug } });
    expect((await db.select().from(toolPolicies))[0]!.selectors).toEqual({ toolNames: [`${ids.name(application!.applicationKey, connection!.config)}:write-doc`, "other:tool"] });
    expect(await renameInstalledPlugins(db)).toBe(0);
  });

  it("waits for the new package to be built, then recovers a plugin that failed meanwhile", async () => {
    const { pluginId } = await installed("error");
    expect(await renameInstalledPlugins(db)).toBe(0);
    for (const old of [null, from.pluginKey]) {
      await build(old);
      expect(await renameInstalledPlugins(db)).toBe(0);
    }
    expect(await plugin(pluginId)).toMatchObject({ pluginKey: from.pluginKey, status: "error" });
    await build();
    expect(await renameInstalledPlugins(db)).toBe(1);
    expect(await plugin(pluginId)).toMatchObject({ pluginKey: to.pluginKey, status: "ready", lastError: null });
  });

  it("leaves a disabled plugin disabled, and two installations alone", async () => {
    const { pluginId } = await installed("disabled");
    await build();
    const [other] = await db.insert(plugins).values({ pluginKey: to.pluginKey, packageName: to.packageName, version: "0.5.0", manifestJson: { id: to.pluginKey } as unknown as PaperclipPluginManifestV1 }).returning();
    expect(await renameInstalledPlugins(db)).toBe(0);
    await db.delete(plugins).where(eq(plugins.id, other!.id));
    expect(await renameInstalledPlugins(db)).toBe(1);
    expect((await plugin(pluginId)).status).toBe("disabled");
  });
});
