/** Creator Desk answers only on its own computer, so the key is never sent anywhere else. */
const HOSTS = ["127.0.0.1", "localhost", "host.docker.internal"];
export const DEFAULT_ADDRESS = "http://127.0.0.1:47821";
const MAX_REPLY = 2 * 1024 * 1024;

/** Carries a message that is safe and useful to show. */
export class CreatorDeskError extends Error {}
/** Creator Desk is closed, unreachable or refusing the key, rather than refusing this one request. */
export class CreatorDeskUnavailable extends CreatorDeskError {}

export function deskAddress(value: unknown): string | null {
  const given = typeof value === "string" && value.trim() ? value.trim() : DEFAULT_ADDRESS;
  try {
    const url = new URL(given);
    return url.protocol === "http:" && HOSTS.includes(url.hostname) && !url.username && !url.password ? url.origin : null;
  } catch { return null; }
}

export async function callTool<T>(settings: { address: string; key: string }, name: string, input: unknown, request: typeof fetch = fetch): Promise<T> {
  let status: number, text: string;
  try {
    const response = await request(`${settings.address}/v1/tools/${name}`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(25_000),
      headers: { Authorization: `Bearer ${settings.key}`, "Content-Type": "application/json" }, body: JSON.stringify(input),
    });
    status = response.status;
    text = await response.text();
  } catch { throw new CreatorDeskUnavailable("Creator Desk isn't answering. It has to be open on the same computer, with agent access turned on"); }
  let reply: { ok?: unknown; value?: unknown; error?: { message?: unknown } } | null = null;
  try { if (text.length <= MAX_REPLY) reply = JSON.parse(text); } catch { /* Reported below. */ }
  if (status === 401) throw new CreatorDeskUnavailable("Creator Desk refused the key. Make a new one in Creator Desk, under Settings, then AI agents");
  if (reply?.ok === true) return reply.value as T;
  const reason = typeof reply?.error?.message === "string" ? reply.error.message.slice(0, 500).replace(/\.$/, "") : null;
  if (!reason) throw new CreatorDeskUnavailable("Something else answered at Creator Desk's address");
  if (status === 403 || status >= 500 || /another channel open/.test(reason)) throw new CreatorDeskUnavailable(reason);
  throw new CreatorDeskError(reason);
}
