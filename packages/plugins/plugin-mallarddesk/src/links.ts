import type { Issue, PluginContext } from "@paperclipai/plugin-sdk";
import type { Priority, Status, Ticket } from "./types.js";
import { recordId, MallardDeskError, type TicketChange, type MallardDesk } from "./mallarddesk.js";

/** The pair as last seen in agreement. `closed` tells which side moved when they differ. */
export interface Link { ticket: string; title: string; ticketStatus: Status; taskStatus: Issue["status"]; closed: boolean }
/** Per company: linked tasks still open, tasks whose last sync failed, and how far MallardDesk was read. */
interface Progress { open: string[]; retry: string[]; since: string | null }

const PROVIDER = "paperclip";
/** Re-read a little, so a change saved while the last read ran is not missed. Reading twice is harmless. */
const OVERLAP_MS = 2 * 60_000;
const TICKET_STATUS: Record<Issue["status"], Status> = { backlog: "backlog", todo: "todo", in_progress: "doing", in_review: "doing", blocked: "doing", done: "done", cancelled: "done" };
const TICKET_PRIORITY: Record<Issue["priority"], Priority> = { critical: "high", high: "high", medium: "normal", low: "low" };
const taskClosed = (issue: Issue) => issue.status === "done" || issue.status === "cancelled";
const taskName = (issue: Issue) => issue.identifier ?? issue.id;
export const linkedTask = (ticket: Ticket) => ticket.references.find(({ provider }) => provider === PROVIDER)?.external_id ?? null;

export function links(ctx: PluginContext, connect: (companyId: string) => Promise<MallardDesk | null>) {
  const queues = new Map<string, Promise<unknown>>();
  /** One at a time for each company, so an event and a check never undo each other. */
  function inTurn<T>(companyId: string, work: () => Promise<T>): Promise<T> {
    const next = (queues.get(companyId) ?? Promise.resolve()).then(work, work);
    queues.set(companyId, next.catch(() => {}));
    return next;
  }
  const linkKey = (issueId: string) => ({ scopeKind: "issue" as const, scopeId: issueId, stateKey: "ticket" });
  const progressKey = (companyId: string) => ({ scopeKind: "company" as const, scopeId: companyId, stateKey: "linked-tickets" });
  const read = async (issueId: string) => await ctx.state.get(linkKey(issueId)) as Link | null;
  const progress = async (companyId: string) => await ctx.state.get(progressKey(companyId)) as Progress | null ?? { open: [], retry: [], since: null };
  const put = (list: string[], id: string, wanted: boolean) => wanted ? [...new Set([...list, id])] : list.filter((entry) => entry !== id);
  async function note(companyId: string, change: (now: Progress) => Progress) {
    const before = await progress(companyId), after = change(before);
    if (JSON.stringify(before) !== JSON.stringify(after)) await ctx.state.set(progressKey(companyId), after);
  }
  async function forget(companyId: string, issueId: string) {
    await ctx.state.delete(linkKey(issueId));
    await note(companyId, (now) => ({ ...now, open: put(now.open, issueId, false), retry: put(now.retry, issueId, false) }));
  }

  /** Bring one linked pair into agreement. Only a ticket that changed since the last agreement moves its task. */
  async function settle(companyId: string, service: MallardDesk, issue: Issue, ticket: Ticket): Promise<Ticket> {
    const link = await read(issue.id);
    if (link && link.ticket !== ticket.id) return ticket;
    const closed = ticket.status === "done";
    if (closed !== taskClosed(issue) && link && link.closed !== closed) {
      issue = await ctx.issues.update(issue.id, { status: closed ? "done" : "todo" }, companyId);
      ctx.logger.info("MallardDesk ticket changed its linked task", { ticket: ticket.id, status: issue.status });
    } else if (closed !== taskClosed(issue) || (!closed && link?.taskStatus !== issue.status && ticket.status !== TICKET_STATUS[issue.status])) {
      ticket = await service.updateTicket(ticket.id, { status: TICKET_STATUS[issue.status] }, ticket.updated_at);
    }
    const next: Link = { ticket: ticket.id, title: ticket.title, ticketStatus: ticket.status, taskStatus: issue.status, closed: ticket.status === "done" };
    if (JSON.stringify(link) !== JSON.stringify(next)) await ctx.state.set(linkKey(issue.id), next);
    await note(companyId, (now) => ({ open: put(now.open, issue.id, !next.closed), retry: put(now.retry, issue.id, false), since: now.since ?? ticket.updated_at }));
    return ticket;
  }
  /** Read the ticket again and settle it. A ticket deleted or unlinked in MallardDesk ends the link. */
  async function refresh(companyId: string, service: MallardDesk, issue: Issue, link: Link): Promise<Ticket | null> {
    let ticket: Ticket;
    try { ticket = await service.ticket(link.ticket); }
    catch (error) {
      if (!(error instanceof MallardDeskError && error.status === 404)) throw error;
      await forget(companyId, issue.id);
      return null;
    }
    if (linkedTask(ticket) !== taskName(issue)) { await forget(companyId, issue.id); return null; }
    return settle(companyId, service, issue, ticket);
  }
  async function task(companyId: string, id: unknown): Promise<Issue> {
    const issue = typeof id === "string" && id.trim() ? await ctx.issues.get(id.trim(), companyId) : null;
    if (!issue) throw new MallardDeskError("There is no such Paperclip task");
    return issue;
  }
  async function attempt(companyId: string, issueId: string, work: () => Promise<unknown>) {
    try { await work(); }
    catch (error) {
      ctx.logger.warn("MallardDesk link will be tried again", { issueId, reason: error instanceof Error ? error.message : "unknown" });
      await note(companyId, (now) => ({ ...now, retry: put(now.retry, issueId, true) }));
    }
  }

  return {
    /** A task changed. Tasks without a ticket, and changes other than status, never reach MallardDesk. */
    taskChanged: (companyId: string, issueId: string) => inTurn(companyId, async () => {
      const link = await read(issueId);
      if (!link) return;
      const issue = await ctx.issues.get(issueId, companyId);
      if (!issue || issue.status === link.taskStatus) return;
      await attempt(companyId, issueId, async () => {
        const service = await connect(companyId);
        if (!service) throw new MallardDeskError("MallardDesk is not connected");
        await refresh(companyId, service, issue, link);
      });
    }),
    /** Tickets just read or changed for another reason: settle the linked ones. */
    ticketsSeen: (companyId: string, service: MallardDesk, tickets: Ticket[]) => inTurn(companyId, async () => {
      for (const ticket of tickets) {
        const name = linkedTask(ticket), issue = name ? await ctx.issues.get(name, companyId) : null;
        if (!issue) continue;
        const link = await read(issue.id);
        if (link?.ticket === ticket.id && link.closed === (ticket.status === "done") && link.closed === taskClosed(issue)) continue;
        await attempt(companyId, issue.id, () => settle(companyId, service, issue, ticket));
      }
    }),
    /** MallardDesk says these tickets changed: read each again and settle it. One that can't be settled now is left for the next check. */
    ticketsChanged: (companyId: string, service: MallardDesk, ticketIds: string[]) => inTurn(companyId, async () => {
      for (const id of ticketIds) {
        const ticket = await service.ticket(recordId(id, "Ticket")).catch((error: unknown) => { if (error instanceof MallardDeskError && error.status === 404) return null; throw error; });
        const name = ticket && linkedTask(ticket), issue = name ? await ctx.issues.get(name, companyId) : null;
        if (ticket && issue) await attempt(companyId, issue.id, () => settle(companyId, service, issue, ticket));
      }
    }),
    /** Catch changes that MallardDesk couldn't report, or can't because this Paperclip has no public address. Idle without open links. */
    check: (companyId: string) => inTurn(companyId, async () => {
      const start = await progress(companyId);
      if (start.open.length === 0 && start.retry.length === 0) return;
      const service = await connect(companyId);
      if (!service) return;
      for (const issueId of start.retry) {
        const link = await read(issueId), issue = link && await ctx.issues.get(issueId, companyId);
        if (!link || !issue) await forget(companyId, issueId);
        else await attempt(companyId, issueId, () => refresh(companyId, service, issue, link));
      }
      const changed = await service.linkedTickets(PROVIDER, start.since ? new Date(Date.parse(start.since) - OVERLAP_MS).toISOString() : null);
      for (const ticket of changed) {
        const issue = await ctx.issues.get(linkedTask(ticket)!, companyId);
        // The list can be older than a write made above, so settle on a fresh copy.
        if (issue) await attempt(companyId, issue.id, async () => {
          const link = await read(issue.id);
          return link?.ticket === ticket.id ? refresh(companyId, service, issue, link) : settle(companyId, service, issue, ticket);
        });
      }
      const latest = changed.reduce((max, { updated_at }) => Date.parse(updated_at) > Date.parse(max) ? updated_at : max, start.since ?? new Date(0).toISOString());
      await note(companyId, (now) => ({ ...now, since: latest }));
    }),
    /** For the task page: reads MallardDesk only when the task has a ticket. */
    show: (companyId: string, issueId: string) => inTurn(companyId, async (): Promise<{ link: Link | null; problem: string | null }> => {
      const issue = await task(companyId, issueId), link = await read(issue.id);
      if (!link) return { link: null, problem: null };
      try {
        const service = await connect(companyId);
        if (!service) return { link, problem: "MallardDesk is not connected." };
        await refresh(companyId, service, issue, link);
        return { link: await read(issue.id), problem: null };
      } catch (error) {
        if (error instanceof MallardDeskError) return { link, problem: error.message };
        throw error;
      }
    }),
    /** Open the task's ticket, or return the one it already has. */
    open: (companyId: string, service: MallardDesk, taskId: unknown, projectId: string, change: TicketChange = {}) => inTurn(companyId, async () => {
      const issue = await task(companyId, taskId), link = await read(issue.id);
      const known = link && await refresh(companyId, service, issue, link);
      if (known) return { item: known, replayed: true };
      const { item, replayed } = await service.createTicket(projectId, { title: issue.title.slice(0, 200), priority: TICKET_PRIORITY[issue.priority], ...change, status: TICKET_STATUS[issue.status] }, taskName(issue));
      return { item: await settle(companyId, service, issue, item), replayed: Boolean(replayed) };
    }),
    link: (companyId: string, service: MallardDesk, taskId: unknown, ticketId: unknown) => inTurn(companyId, async () => {
      const issue = await task(companyId, taskId), id = recordId(ticketId, "Ticket"), link = await read(issue.id);
      if (link && link.ticket !== id && await refresh(companyId, service, issue, link)) throw new MallardDeskError(`${taskName(issue)} already has ticket #${link.ticket}. Unlink it first`);
      const other = linkedTask(await service.ticket(id));
      if (other && other !== taskName(issue)) throw new MallardDeskError(`Ticket #${id} is already linked to ${other}`);
      return settle(companyId, service, issue, await service.linkTicket(id, PROVIDER, taskName(issue)));
    }),
    unlink: (companyId: string, service: MallardDesk, taskId: unknown) => inTurn(companyId, async () => {
      const issue = await task(companyId, taskId), link = await read(issue.id);
      if (!link) return;
      const ticket = await service.ticket(link.ticket).catch((error: unknown) => { if (error instanceof MallardDeskError && error.status === 404) return null; throw error; });
      if (ticket && linkedTask(ticket) === taskName(issue)) await service.unlinkTicket(link.ticket, PROVIDER);
      await forget(companyId, issue.id);
    }),
    /** Closing a ticket closes its task, which would skip the task's own review. So agents finish the task instead. */
    async agentMayMove(companyId: string, ticket: Ticket, status: Status) {
      const name = linkedTask(ticket), issue = name ? await ctx.issues.get(name, companyId) : null;
      if (!issue || (status === "done") === taskClosed(issue)) return;
      throw new MallardDeskError(`Ticket #${ticket.id} is linked to ${name} and ${status === "done" ? "closes" : "reopens"} with it. Change ${name} in Paperclip instead`);
    },
  };
}
export type Links = ReturnType<typeof links>;
