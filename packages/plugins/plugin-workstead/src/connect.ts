import { createHash, randomBytes } from "node:crypto";
import { webAddress, WorksteadError } from "./workstead.js";

const LIFETIME_MS = 10 * 60_000;
type Pending = { url: string; returnTo: string; verifier: string; companyId: string; userId: string; expires: number };

/** Workstead sends people back only over HTTPS or to their own computer. */
export function returnAddress(value: unknown): string {
  try {
    const url = new URL(String(value));
    const local = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((local || url.protocol === "https:") && !url.username && !url.password) return url.origin + url.pathname;
  } catch { /* Reported below. */ }
  throw new WorksteadError("Open Paperclip at localhost or over HTTPS, then press Connect again");
}

/** Approvals in progress. A restart forgets them, and the person presses Connect again. */
export function connections(request: typeof fetch) {
  const pending = new Map<string, Pending>();
  const ask = async (url: string, init: RequestInit = {}) => {
    try { return await request(url, { redirect: "manual", signal: AbortSignal.timeout(20_000), ...init }); }
    catch { throw new WorksteadError("Workstead didn't answer at that address. Check that it opens in your browser"); }
  };
  return {
    async start(input: { address: unknown; returnTo: unknown; companyId: string; userId: string }): Promise<{ url: string; approveUrl: string }> {
      const typed = typeof input.address === "string" ? input.address.trim() : "";
      const url = webAddress(typed && !/^[a-z]+:\/\//i.test(typed) ? `https://${typed}` : typed);
      if (!url) throw new WorksteadError("Enter your Workstead address, for example https://workstead.example.com");
      const returnTo = returnAddress(input.returnTo);
      const response = await ask(`${url}/connect/`), next = response.headers.get("location") ?? "";
      if (next.includes("/installation/")) throw new WorksteadError("That Workstead has no database yet. Check that this is the right address");
      if (next.includes("/setup/")) throw new WorksteadError("Open that Workstead and create your admin account first, then press Connect again");
      if (!next.includes("/login/")) throw new WorksteadError(response.status === 404 ? "That Workstead is too old for the Connect button. Update it first" : "That address doesn't look like a Workstead");
      const now = Date.now();
      for (const [key, entry] of pending) if (entry.expires <= now) pending.delete(key);
      const state = randomBytes(32).toString("base64url"), verifier = randomBytes(48).toString("base64url");
      pending.set(state, { url, returnTo, verifier, companyId: input.companyId, userId: input.userId, expires: now + LIFETIME_MS });
      return { url, approveUrl: `${url}/connect/?${new URLSearchParams({ app: "Paperclip", return_to: returnTo, state, challenge: createHash("sha256").update(verifier).digest("base64url") })}` };
    },
    async finish(input: { state: string; code: string; companyId: string; userId: string }): Promise<{ url: string; token: string }> {
      const entry = pending.get(input.state);
      if (!entry || entry.expires <= Date.now() || entry.companyId !== input.companyId || entry.userId !== input.userId)
        throw new WorksteadError("This approval has expired. Press Connect again");
      pending.delete(input.state);
      const response = await ask(`${entry.url}/api/v1/connect/token/`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: input.code, verifier: entry.verifier, return_to: entry.returnTo }) });
      const body = await response.json().catch(() => null) as { token?: unknown } | null;
      if (!response.ok || typeof body?.token !== "string") throw new WorksteadError("Workstead didn't accept the approval. Press Connect again");
      return { url: entry.url, token: body.token };
    },
  };
}
