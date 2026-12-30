/**
 * Moves an installed plugin to a new id.
 *
 * A plugin's id, folder, package name, connector slug and setting names are
 * stored with each installation. When a plugin's code changes one of them, the
 * installation has to change with it, or the plugin stops loading and its
 * connections are lost. Each entry below is applied once, at startup, before
 * any plugin loads. The plugin keeps its row, so everything that refers to the
 * row (state, secrets, jobs, logs) needs no change. Recorded activity keeps the
 * names it was recorded with.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import {
  pluginConfig, plugins, toolApplications, toolConnections, toolPolicies, toolProfileEntries, type Db,
} from "@paperclipai/db";
import { pluginAppSlug } from "@paperclipai/shared";
import { logger } from "../middleware/logger.js";
import { connectionToolNamespace } from "./tool-gateway.js";

type PluginNames = { pluginKey: string; packageName: string; folder: string; appSlug: string };
export interface PluginRename {
  from: PluginNames;
  to: PluginNames;
  /** Setting names, old to new. */
  settings: Record<string, string>;
}

export const PLUGIN_RENAMES: PluginRename[] = [{
  from: { pluginKey: "madmallard.workstead", packageName: "@madmallard/paperclip-plugin-workstead", folder: "plugin-workstead", appSlug: "workstead" },
  to: { pluginKey: "madmallard.mallarddesk", packageName: "@madmallard/paperclip-plugin-mallarddesk", folder: "plugin-mallarddesk", appSlug: "mallarddesk" },
  settings: { worksteadUrl: "mallarddeskUrl" },
}];

/** Where the renamed package is, or null while it is missing or not built. */
function renamedPackagePath(packagePath: string | null, { from, to }: PluginRename): string | null {
  if (!packagePath) return null;
  const target = path.basename(packagePath) === from.folder ? path.join(path.dirname(packagePath), to.folder) : packagePath;
  try {
    const pkg = JSON.parse(readFileSync(path.join(target, "package.json"), "utf8")) as { name?: string; paperclipPlugin?: { manifest?: string } };
    // A build from before the rename may have been moved along with the folder.
    return pkg.name === to.packageName && readFileSync(path.join(target, pkg.paperclipPlugin?.manifest ?? "dist/manifest.js"), "utf8").includes(to.pluginKey) ? target : null;
  } catch { return null; }
}

const replaced = (column: SQL | unknown, from: string, to: string) => sql`replace(${column}::text, ${from}, ${to})`;
const replacedJson = (column: unknown, from: string, to: string) => sql`replace(${column}::text, ${from}, ${to})::jsonb`;

async function renamePlugin(db: Db, rename: PluginRename): Promise<boolean> {
  const { from, to, settings } = rename;
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(plugins).where(inArray(plugins.pluginKey, [from.pluginKey, to.pluginKey])).for("update");
    const plugin = rows.find((row) => row.pluginKey === from.pluginKey);
    if (!plugin) return false;
    if (rows.length > 1) {
      logger.warn({ from: from.pluginKey, to: to.pluginKey }, "Both the old and the new name of a renamed plugin are installed; leaving both as they are");
      return false;
    }
    const packagePath = renamedPackagePath(plugin.packagePath, rename);
    if (!packagePath) {
      logger.warn({ from: from.pluginKey, to: to.pluginKey, package: to.packageName },
        "A plugin has a new name, but its new package is not built yet. Build it and restart; nothing was changed");
      return false;
    }
    const now = new Date();
    await tx.update(plugins).set({
      pluginKey: to.pluginKey, packageName: to.packageName, packagePath,
      // The loader refreshes the rest of the manifest from the package.
      manifestJson: { ...plugin.manifestJson, id: to.pluginKey },
      // It could not load while its old folder was gone.
      ...(plugin.status === "error" ? { status: "ready" as const, lastError: null } : {}), updatedAt: now,
    }).where(eq(plugins.id, plugin.id));

    const configs = await tx.select({ id: pluginConfig.id, configJson: pluginConfig.configJson }).from(pluginConfig).where(eq(pluginConfig.pluginId, plugin.id));
    for (const row of configs) {
      const configJson = Object.fromEntries(Object.entries(row.configJson).map(([key, value]) => [settings[key] ?? key, value]));
      await tx.update(pluginConfig).set({ configJson }).where(eq(pluginConfig.id, row.id));
    }

    const oldSlug = pluginAppSlug(from.pluginKey, from.appSlug), newSlug = pluginAppSlug(to.pluginKey, to.appSlug);
    const connections = await tx.select({ connection: toolConnections, application: toolApplications }).from(toolConnections)
      .innerJoin(toolApplications, eq(toolApplications.id, toolConnections.applicationId))
      .where(sql`${toolConnections.config}->>'sourceTemplateKey' = ${oldSlug} or ${toolConnections.transportConfig}->>'sourceTemplateKey' = ${oldSlug}`);
    await tx.update(toolConnections).set({
      uid: replaced(toolConnections.uid, oldSlug, newSlug) as SQL<string>,
      config: replacedJson(toolConnections.config, oldSlug, newSlug),
      transportConfig: replacedJson(toolConnections.transportConfig, oldSlug, newSlug),
    }).where(sql`strpos(concat(${toolConnections.uid}, ${toolConnections.config}::text, ${toolConnections.transportConfig}::text), ${oldSlug}) > 0`);
    await tx.update(toolApplications).set({
      applicationKey: replaced(toolApplications.applicationKey, oldSlug, newSlug) as SQL<string>,
      metadata: replacedJson(toolApplications.metadata, oldSlug, newSlug),
    }).where(sql`strpos(concat(${toolApplications.applicationKey}, ${toolApplications.metadata}::text), ${oldSlug}) > 0`);

    // Agents call a tool by a name made from the application's key, and tool rules hold that name.
    for (const { connection, application } of connections) {
      const namespace = (applicationKey: string | null) => connectionToolNamespace({
        connectionId: connection.id, transport: connection.transport, connectionName: connection.name, config: connection.config, applicationKey, applicationName: application.name,
      });
      const before = namespace(application.applicationKey), after = namespace(application.applicationKey?.replace(oldSlug, newSlug) ?? null);
      if (before === after) continue;
      await tx.update(toolPolicies).set({
        selectors: replacedJson(toolPolicies.selectors, before, after),
        conditions: replacedJson(toolPolicies.conditions, before, after),
        config: replacedJson(toolPolicies.config, before, after),
      }).where(and(eq(toolPolicies.companyId, connection.companyId), sql`strpos(concat(${toolPolicies.selectors}::text, ${toolPolicies.conditions}::text, ${toolPolicies.config}::text), ${before}) > 0`));
      await tx.update(toolProfileEntries).set({
        toolName: replaced(toolProfileEntries.toolName, before, after) as SQL<string>,
        conditions: replacedJson(toolProfileEntries.conditions, before, after),
      }).where(and(eq(toolProfileEntries.companyId, connection.companyId), sql`strpos(concat(${toolProfileEntries.toolName}, ${toolProfileEntries.conditions}::text), ${before}) > 0`));
    }
    logger.info({ from: from.pluginKey, to: to.pluginKey, connections: connections.length }, "Moved an installed plugin to its new name");
    return true;
  });
}

/** Never rejects: a rename that fails changes nothing, and startup goes on. */
export async function renameInstalledPlugins(db: Db, renames: PluginRename[] = PLUGIN_RENAMES): Promise<number> {
  let done = 0;
  for (const rename of renames) {
    try { if (await renamePlugin(db, rename)) done += 1; }
    catch (error) { logger.error({ err: error, from: rename.from.pluginKey }, "Could not move an installed plugin to its new name; nothing was changed"); }
  }
  return done;
}
