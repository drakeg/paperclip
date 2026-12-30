import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { PluginContext, PluginWebhookInput } from "@paperclipai/plugin-sdk";
import { APP_SLUG, PLUGIN_ID, WEBHOOK_KEY } from "./manifest.js";
import { MallardDeskError, webAddress, type MallardDesk } from "./mallarddesk.js";
import type { Updates } from "./types.js";

/** What MallardDesk was last asked for. `key` changes with the address or the connection. */
interface Asked { key: string; problem: string | null; at: string }
export interface Connection { service: MallardDesk; secret: string }

const HOUR = 60 * 60_000;
/** MallardDesk stops after three days without an answer, so ask again now and then. */
const ASK_AGAIN_MS = 24 * HOUR;
const MAX_AGE_SECONDS = 5 * 60;
const stateKey = (companyId: string) => ({ scopeKind: "company" as const, scopeId: companyId, stateKey: "updates" });

/** Both sides can work this out from the connection, so there is no second secret to store or copy. */
export const signingSecret = (token: string) => createHmac("sha256", token).update("mallarddesk.webhook.v1").digest("hex");

export function signedBy(secrets: Iterable<[string, string]>, header: unknown, body: string, now = Date.now()): string | null {
  const [, stamp, signature] = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(typeof header === "string" ? header : "") ?? [];
  if (!stamp || !signature || Math.abs(now / 1000 - Number(stamp)) > MAX_AGE_SECONDS) return null;
  const given = Buffer.from(signature, "hex");
  for (const [companyId, secret] of secrets) if (timingSafeEqual(given, createHmac("sha256", secret).update(`${stamp}.${body}`).digest())) return companyId;
  return null;
}

export function updates(ctx: PluginContext, connect: (companyId: string) => Promise<Connection | null>, hand: (companyId: string, tickets: string[]) => Promise<void>) {
  /** Kept in memory, so a message can be checked without asking Paperclip for anything. */
  const secrets = new Map<string, string>();

  /** Ask MallardDesk to send changes here, or to stop. Does nothing while what was asked still holds. */
  async function arrange(companyId: string, connection: Connection, soon = false): Promise<Updates> {
    secrets.set(companyId, connection.secret);
    const address = webAddress((await ctx.config.get(companyId)).publicUrl);
    const asked = await ctx.state.get(stateKey(companyId)) as Asked | null;
    if (!address) {
      if (asked) { await connection.service.stopUpdates(); await ctx.state.delete(stateKey(companyId)); }
      return { on: false, problem: null };
    }
    const key = createHash("sha256").update(`${address} ${connection.secret}`).digest("hex");
    const age = asked ? Date.now() - Date.parse(asked.at) : Infinity;
    if (asked?.key === key && age < (asked.problem ? soon ? 0 : HOUR : ASK_AGAIN_MS)) return { on: !asked.problem, problem: asked.problem };
    let problem: string | null = null;
    try { await connection.service.sendUpdates(`${address}/api/plugins/${PLUGIN_ID}/webhooks/${WEBHOOK_KEY}`, connection.secret); }
    catch (error) {
      if (!(error instanceof MallardDeskError)) throw error;
      problem = error.status === 404 ? "This MallardDesk is too old to send changes. Update it first." : error.message;
      ctx.logger.warn("MallardDesk can't send changes here", { app: APP_SLUG, reason: problem });
    }
    await ctx.state.set(stateKey(companyId), { key, problem, at: new Date().toISOString() } satisfies Asked);
    return { on: !problem, problem };
  }

  return {
    arrange,
    forget: async (companyId: string) => { secrets.delete(companyId); await ctx.state.delete(stateKey(companyId)); },
    /** Checks that a message is genuine and hands the work on. MallardDesk waits three seconds at most, so it isn't done here. */
    async receive(input: Pick<PluginWebhookInput, "endpointKey" | "headers" | "rawBody">): Promise<void> {
      if (input.endpointKey !== WEBHOOK_KEY) throw new Error("Unknown webhook");
      const header = input.headers["mallarddesk-signature"];
      let companyId = signedBy(secrets, header, input.rawBody);
      if (!companyId && secrets.size === 0) {
        // Just after a restart nothing is in memory yet.
        for (const { id } of await ctx.companies.list()) { const found = await connect(id); if (found) secrets.set(id, found.secret); }
        companyId = signedBy(secrets, header, input.rawBody);
      }
      if (!companyId) throw new Error("This message isn't signed by a connected MallardDesk");
      const { events } = JSON.parse(input.rawBody) as { events?: { type?: string; task_id?: string; references?: { provider?: string }[] }[] };
      const tickets = [...new Set((events ?? []).filter((event) => event.type?.startsWith("task.") && event.references?.some(({ provider }) => provider === "paperclip")).map(({ task_id }) => String(task_id)))];
      if (tickets.length) await hand(companyId, tickets);
    },
  };
}
