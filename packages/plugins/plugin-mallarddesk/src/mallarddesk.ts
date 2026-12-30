import { PRIORITIES, STATUSES, type Doc, type Priority, type Project, type Status, type Ticket } from "./types.js";

export class MallardDeskError extends Error {
  constructor(message: string, readonly status: number | null = null) { super(message); }
}
const ID = /^\d{1,18}$/;
/** MallardDesk ids go into the path, so only its own numeric ids are accepted. */
export function recordId(value: unknown, name: string): string {
  const id = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  if (!ID.test(id)) throw new MallardDeskError(`${name} must be a MallardDesk number, for example 12`);
  return id;
}
export const DEFAULT_ADDRESS = "https://mallarddesk.vercel.app";
/** Addresses the hosted MallardDesk had as Workstead. Same site and data, so saved connections carry on. */
const FORMER_HOSTS = ["madmallard-workstead.vercel.app", "workstead-xi.vercel.app"];
export function webAddress(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (FORMER_HOSTS.includes(url.hostname)) url.href = DEFAULT_ADDRESS + url.pathname;
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href.replace(/\/+$/, "") : null;
  } catch { return null; }
}
export interface TicketChange { title?: string; description?: string; status?: Status; priority?: Priority }
export function ticketChange(input: Record<string, unknown>): TicketChange {
  const change: TicketChange = {};
  if (input.title !== undefined) {
    const title = typeof input.title === "string" ? input.title.trim() : "";
    if (!title || title.length > 200) throw new MallardDeskError("A title is 1 to 200 characters long");
    change.title = title;
  }
  if (input.description !== undefined) {
    if (typeof input.description !== "string" || input.description.length > 100_000) throw new MallardDeskError("The description is too long");
    change.description = input.description;
  }
  if (input.status !== undefined) {
    if (!STATUSES.includes(input.status as Status)) throw new MallardDeskError(`Status is one of ${STATUSES.join(", ")}`);
    change.status = input.status as Status;
  }
  if (input.priority !== undefined) {
    if (!PRIORITIES.includes(input.priority as Priority)) throw new MallardDeskError(`Priority is one of ${PRIORITIES.join(", ")}`);
    change.priority = input.priority as Priority;
  }
  return change;
}

const MAX_PAGES = 10;

export function mallardDesk(url: string, token: string, request: typeof fetch = fetch) {
  async function call<T>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
    let response: Response;
    try {
      response = await request(`${url}/api/v1${path}`, { method: init.method ?? "GET", redirect: "error", signal: AbortSignal.timeout(15_000),
        headers: { Authorization: `Bearer ${token}`, ...(init.body === undefined ? {} : { "Content-Type": "application/json" }), ...init.headers },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }) });
    } catch { throw new MallardDeskError("MallardDesk is not answering"); }
    if (response.ok) return await response.json() as T;
    const detail = await response.json().then((body: { error?: unknown }) => typeof body?.error === "string" ? body.error : null, () => null);
    throw new MallardDeskError(
      response.status === 401 ? "MallardDesk no longer accepts this connection. Connect again."
      : response.status === 409 ? "Someone else changed this first. Reload it, then make your change again."
      : response.status === 429 ? "MallardDesk is busy. Try again in a minute."
      : detail ?? `MallardDesk could not do that (${response.status})`, response.status);
  }
  async function all<T>(path: string): Promise<{ items: T[]; first: Record<string, unknown> }> {
    const items: T[] = [];
    let first: Record<string, unknown> | null = null, after: string | null = null;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const body: { items: T[]; next_after: string | null } = await call(`${path}${path.includes("?") ? "&" : "?"}after=${after ?? 0}`);
      first ??= body as unknown as Record<string, unknown>;
      items.push(...body.items);
      after = body.next_after;
      if (!after) break;
    }
    return { items, first: first ?? {} };
  }

  return {
    /** MallardDesk tries the address first, and answers with the reason when it can't reach it. */
    async sendUpdates(address: string, secret: string) { await call("/webhook/", { method: "PUT", body: { url: address, secret } }); },
    async stopUpdates() { await call("/webhook/", { method: "DELETE" }).catch((error: unknown) => { if (!(error instanceof MallardDeskError && error.status === 404)) throw error; }); },
    async disconnect() { await call("/connect/token/", { method: "DELETE" }); },
    async projects() {
      const { items, first } = await all<Project>("/projects/");
      return { projects: items, space: (first.space as { name?: string } | undefined)?.name ?? null };
    },
    async createProject(name: string) {
      if (!name || name.length > 120) throw new MallardDeskError("A project name is 1 to 120 characters long");
      return (await call<{ item: Project }>("/projects/", { method: "POST", body: { name } })).item;
    },
    async tickets(projectId: string, status?: Status) {
      return (await all<Ticket>(`/tasks/?project_id=${projectId}${status ? `&status=${status}` : ""}`)).items;
    },
    /** Tickets linked to another service, optionally only those changed since a time. */
    async linkedTickets(provider: string, since: string | null) {
      return (await all<Ticket>(`/tasks/?provider=${provider}${since ? `&updated_since=${encodeURIComponent(since)}` : ""}`)).items;
    },
    async linkTicket(id: string, provider: string, externalId: string) {
      try { return (await call<{ item: Ticket }>(`/tasks/${id}/references/${provider}/`, { method: "PUT", body: { external_id: externalId, url: "" } })).item; }
      catch (error) {
        if (error instanceof MallardDeskError && error.status === 409) throw new MallardDeskError(`${externalId} is already linked to another ticket`, 409);
        throw error;
      }
    },
    async unlinkTicket(id: string, provider: string) { await call(`/tasks/${id}/references/${provider}/`, { method: "DELETE" }); },
    async ticket(id: string) { return (await call<{ item: Ticket }>(`/tasks/${id}/`)).item; },
    /** With a Paperclip ticket named, asking twice returns the same MallardDesk ticket. */
    async createTicket(projectId: string, change: TicketChange, paperclipTicket?: string) {
      if (!change.title) throw new MallardDeskError("A ticket needs a title");
      return await call<{ item: Ticket; replayed?: boolean }>("/tasks/", { method: "POST", body: { project_id: projectId, status: "todo", ...change,
        ...(paperclipTicket ? { reference: { provider: "paperclip", external_id: paperclipTicket, url: "" } } : {}) } });
    },
    async updateTicket(id: string, change: TicketChange, seen?: string) {
      if (Object.keys(change).length === 0) throw new MallardDeskError("Say what to change");
      return (await call<{ item: Ticket }>(`/tasks/${id}/`, { method: "PATCH", body: change, headers: seen ? { "If-Unmodified-Since-Version": seen } : {} })).item;
    },
    async docs(projectId: string) { return (await all<Doc>(`/projects/${projectId}/pages/`)).items; },
    async doc(projectId: string, id: string) { return (await call<{ item: Doc }>(`/projects/${projectId}/pages/${id}/`)).item; },
    async createDoc(projectId: string, title: string, body: string) {
      return (await call<{ item: Doc }>(`/projects/${projectId}/pages/`, { method: "POST", body: { title, body } })).item;
    },
    async updateDoc(projectId: string, id: string, change: { title?: string; body?: string; version: number }) {
      return (await call<{ item: Doc }>(`/projects/${projectId}/pages/${id}/`, { method: "PATCH", body: change })).item;
    },
  };
}
export type MallardDesk = ReturnType<typeof mallardDesk>;
