import { useState, type FormEvent } from "react";
import { useHostNavigation, usePluginAction, usePluginData, type PluginDetailTabProps } from "@paperclipai/plugin-sdk/ui";
import type { Link } from "../links.js";
import { STATUS_LABEL, type Overview } from "../types.js";
import { styles } from "./styles.js";

const problem = (error: unknown) => (error as { message?: string } | null)?.message ?? "Something went wrong";

/** Loaded only when someone asks to link, so an ordinary task page never contacts MallardDesk. */
function Choose({ companyId, busy, onOpen, onLink, onCancel }: { companyId: string; busy: boolean; onOpen: (project: string) => void; onLink: (ticket: string) => void; onCancel: () => void }) {
  const overview = usePluginData<Overview>("overview", { companyId });
  const [chosen, setChosen] = useState<string | null>(null), [ticket, setTicket] = useState("");
  if (overview.error || (overview.data && !overview.data.available)) return <p role="alert" className="mma-error">{overview.error ? problem(overview.error) : overview.data?.reason ?? "MallardDesk is not connected."}</p>;
  if (!overview.data) return <p className="mma-muted">Loading…</p>;
  const project = chosen ?? overview.data.projects[0]?.id;
  return <div className="mma-stack">
    {project ? <div className="mma-row"><select className="mma-auto" aria-label="Project" value={project} onChange={(event) => setChosen(event.target.value)}>{overview.data.projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>
      <button type="button" className="mma-btn mma-primary mma-sm" disabled={busy} onClick={() => onOpen(project)}>Open ticket</button></div>
      : <p className="mma-muted">Create a project on the MallardDesk page first.</p>}
    <form className="mma-row" onSubmit={(event: FormEvent) => { event.preventDefault(); onLink(ticket.trim()); }}>
      <input style={{ maxWidth: 180 }} inputMode="numeric" aria-label="Existing ticket number" placeholder="Existing ticket #" value={ticket} onChange={(event) => setTicket(event.target.value)} />
      <button type="submit" className="mma-btn mma-sm" disabled={busy || !ticket.trim()}>Link</button><button type="button" className="mma-btn mma-sm" onClick={onCancel}>Cancel</button></form>
  </div>;
}

export function TaskTicket({ context }: PluginDetailTabProps) {
  const companyId = context.companyId ?? "", issueId = context.entityId;
  const navigation = useHostNavigation();
  const data = usePluginData<{ connected: boolean; link: Link | null; problem: string | null }>("task-ticket", { companyId, issueId });
  const open = usePluginAction("open-task-ticket"), link = usePluginAction("link-ticket"), unlink = usePluginAction("unlink-ticket");
  const [choosing, setChoosing] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await work(); setChoosing(false); } catch (reason) { setError(problem(reason)); } finally { setBusy(false); data.refresh(); }
  };
  const ticket = data.data?.link;
  return <div className="mma" style={{ gap: 12 }}><style>{styles}</style>
    <div className="mma-row mma-between"><strong>MallardDesk ticket</strong>
      {ticket ? <button type="button" className="mma-btn mma-sm" disabled={busy} onClick={() => void run(() => unlink({ companyId, issueId }))}>Unlink</button>
        : data.data?.connected && !choosing && <button type="button" className="mma-btn mma-sm" onClick={() => { setError(null); setChoosing(true); }}>Link a ticket</button>}</div>
    {data.error ? <p role="alert" className="mma-error">{problem(data.error)} <button type="button" className="mma-link" onClick={data.refresh}>Try again</button></p>
      : !data.data ? <p className="mma-muted">Loading…</p>
      : ticket ? <p><a {...navigation.linkProps("/mallarddesk")}>#{ticket.ticket} {ticket.title}</a> <span className="mma-muted">· {STATUS_LABEL[ticket.ticketStatus]}</span></p>
      : !data.data.connected ? <p className="mma-muted"><a {...navigation.linkProps("/mallarddesk")}>Connect MallardDesk</a> to link a ticket.</p>
      : choosing ? <Choose companyId={companyId} busy={busy} onOpen={(project) => void run(() => open({ companyId, issueId, project }))} onLink={(number) => void run(() => link({ companyId, issueId, ticket: number }))} onCancel={() => setChoosing(false)} />
      : <p className="mma-muted">No ticket linked.</p>}
    {(error ?? data.data?.problem) && <p role="alert" className="mma-error">{error ?? data.data?.problem}</p>}
  </div>;
}
