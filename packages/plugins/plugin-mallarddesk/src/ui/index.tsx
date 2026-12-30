import { useEffect, useState, type FormEvent } from "react";
import { MarkdownBlock, useHostNavigation, usePluginAction, usePluginData, type PluginPageProps, type PluginSidebarProps } from "@paperclipai/plugin-sdk/ui";
import { PRIORITIES, STATUS_LABEL, STATUSES, type Doc, type Overview, type Project, type Status, type Ticket } from "../types.js";
import { ConnectForm, DisconnectButton, useConnectReturn } from "./connection.js";
import { styles } from "./styles.js";

export { TaskTicket } from "./task-ticket.js";

const problem = (error: unknown) => error instanceof Error ? error.message : (error as { message?: string } | null)?.message ?? "Something went wrong";
const openCount = (project: Project) => project.tasks.backlog + project.tasks.todo + project.tasks.doing;
const DONE_SHOWN = 10;

export function SidebarLink(_props: PluginSidebarProps) {
  const navigation = useHostNavigation();
  return <a {...navigation.linkProps("/mallarddesk")} className="flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-foreground/80 transition-colors hover:bg-accent/50 hover:text-foreground" style={{ textDecoration: "none" }}>
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="5" height="16" rx="1" /><rect x="10" y="4" width="5" height="10" rx="1" /><rect x="17" y="4" width="4" height="13" rx="1" /></svg>
    <span className="flex-1 truncate">MallardDesk</span></a>;
}

/** Runs one change at a time and keeps the reason when it fails. */
function useChange() {
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  return { busy, error, clear: () => setError(null), run: async (work: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await work(); return true; } catch (reason) { setError(problem(reason)); return false; } finally { setBusy(false); }
  } };
}

function TicketForm({ ticket, busy, error, onSave, onCancel }: { ticket: Ticket | null; busy: boolean; error: string | null; onSave: (change: Partial<Ticket>) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(ticket?.title ?? ""), [description, setDescription] = useState(ticket?.description ?? "");
  const [status, setStatus] = useState<Status>(ticket?.status ?? "todo"), [priority, setPriority] = useState(ticket?.priority ?? "normal");
  return <form className="mma-card" aria-label={ticket ? `Ticket ${ticket.id}` : "New ticket"} onSubmit={(event: FormEvent) => { event.preventDefault(); onSave({ title: title.trim(), description, status, priority }); }}>
    <h2>{ticket ? `Ticket #${ticket.id}` : "New ticket"}</h2>
    <label>Title<input autoFocus maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
    <label>Description<textarea rows={5} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
    <div className="mma-row"><label>Status<select className="mma-auto" value={status} onChange={(event) => setStatus(event.target.value as Status)}>{STATUSES.map((entry) => <option key={entry} value={entry}>{STATUS_LABEL[entry]}</option>)}</select></label>
      <label>Priority<select className="mma-auto" value={priority} onChange={(event) => setPriority(event.target.value as Ticket["priority"])}>{PRIORITIES.map((entry) => <option key={entry} value={entry}>{entry[0]!.toUpperCase() + entry.slice(1)}</option>)}</select></label></div>
    {error && <p role="alert" className="mma-error">{error}</p>}
    <div className="mma-row"><button type="submit" className="mma-btn mma-primary" disabled={busy || !title.trim()}>{ticket ? "Save" : "Open ticket"}</button><button type="button" className="mma-btn" onClick={onCancel}>Cancel</button></div>
  </form>;
}

function Tickets({ companyId, project, onChanged }: { companyId: string; project: string; onChanged: () => void }) {
  const tickets = usePluginData<Ticket[]>("tickets", { companyId, project });
  const create = usePluginAction("create-ticket"), update = usePluginAction("update-ticket"), change = useChange();
  const [editing, setEditing] = useState<Ticket | "new" | null>(null), [allDone, setAllDone] = useState(false);
  const refresh = () => { tickets.refresh(); onChanged(); };
  const move = (ticket: Ticket, status: Status) => void change.run(() => update({ companyId, ticket: ticket.id, change: { status }, seen: ticket.updated_at })).then(refresh);
  const save = (next: Partial<Ticket>) => void change.run(() => editing === "new" ? create({ companyId, project, change: next })
    : update({ companyId, ticket: (editing as Ticket).id, change: next, seen: (editing as Ticket).updated_at })).then((saved) => { if (saved) { setEditing(null); refresh(); } });
  if (editing) return <TicketForm key={editing === "new" ? "new" : editing.id} ticket={editing === "new" ? null : editing} busy={change.busy} error={change.error} onSave={save} onCancel={() => { change.clear(); setEditing(null); refresh(); }} />;
  if (tickets.error) return <p role="alert">Couldn't load tickets. {problem(tickets.error)} <button type="button" className="mma-link" onClick={tickets.refresh}>Try again</button></p>;
  if (!tickets.data) return <p className="mma-muted">Loading…</p>;
  return <div className="mma-stack">
    <div className="mma-row"><button type="button" className="mma-btn mma-primary mma-sm" onClick={() => { change.clear(); setEditing("new"); }}>New ticket</button>{change.error && <p role="alert" className="mma-error">{change.error}</p>}</div>
    <div className="mma-board">{STATUSES.map((status) => {
      const column = tickets.data!.filter((ticket) => ticket.status === status).sort((a, b) => status === "done" ? b.updated_at.localeCompare(a.updated_at) : PRIORITIES.indexOf(b.priority) - PRIORITIES.indexOf(a.priority));
      const shown = status === "done" && !allDone ? column.slice(0, DONE_SHOWN) : column;
      return <section key={status} className="mma-column" aria-label={STATUS_LABEL[status]}><div className="mma-row mma-between"><strong>{STATUS_LABEL[status]}</strong><span className="mma-small mma-muted">{column.length}</span></div>
        {shown.map((ticket) => { const linked = ticket.references.map(({ external_id }) => external_id).join(", ");
          return <article key={ticket.id} className="mma-ticket"><button type="button" className="mma-title" onClick={() => { change.clear(); setEditing(ticket); }}>{ticket.title}</button>
            <p className="mma-small mma-muted">#{ticket.id}{ticket.priority !== "normal" && ` · ${ticket.priority} priority`}{linked && ` · ${linked}`}</p>
            <div className="mma-row" style={{ gap: 6 }}>
              {status !== "doing" && status !== "done" && <button type="button" className="mma-btn mma-sm" disabled={change.busy} onClick={() => move(ticket, "doing")}>Start</button>}
              {status !== "done" ? <button type="button" className="mma-btn mma-sm" disabled={change.busy} onClick={() => move(ticket, "done")}>Close</button>
                : <button type="button" className="mma-btn mma-sm" disabled={change.busy} onClick={() => move(ticket, "todo")}>Reopen</button>}</div></article>; })}
        {column.length > shown.length && <button type="button" className="mma-link mma-small" onClick={() => setAllDone(true)}>Show {column.length - shown.length} more</button>}
      </section>; })}</div>
  </div>;
}

function Docs({ companyId, project, onChanged }: { companyId: string; project: string; onChanged: () => void }) {
  const docs = usePluginData<Doc[]>("docs", { companyId, project });
  const saveAction = usePluginAction("save-doc"), change = useChange();
  const [selected, setSelected] = useState<string | null>(null), [draft, setDraft] = useState<{ doc: Doc | null; title: string; body: string } | null>(null);
  const list = [...docs.data ?? []].sort((a, b) => a.title.localeCompare(b.title));
  const doc = list.find(({ id }) => id === selected) ?? list[0];
  const save = async (event: FormEvent) => {
    event.preventDefault();
    let saved: Doc | undefined;
    if (await change.run(async () => { saved = await saveAction({ companyId, project, title: draft!.title, body: draft!.body, ...(draft!.doc ? { doc: draft!.doc.id, version: draft!.doc.version } : {}) }) as Doc; })) {
      setSelected(saved!.id); setDraft(null); docs.refresh(); onChanged();
    }
  };
  if (docs.error) return <p role="alert">Couldn't load documents. {problem(docs.error)} <button type="button" className="mma-link" onClick={docs.refresh}>Try again</button></p>;
  if (!docs.data) return <p className="mma-muted">Loading…</p>;
  if (draft) return <form className="mma-stack" onSubmit={(event) => void save(event)}>
    <label>Title<input autoFocus maxLength={200} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
    <label>Text<textarea rows={18} maxLength={100_000} value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} /></label>
    {change.error && <p role="alert" className="mma-error">{change.error}</p>}
    <div className="mma-row"><button type="submit" className="mma-btn mma-primary" disabled={change.busy || !draft.title.trim()}>Save</button><button type="button" className="mma-btn" onClick={() => { change.clear(); setDraft(null); docs.refresh(); }}>Cancel</button>
      <span className="mma-small mma-muted">Markdown works. Leave out passwords and keys.</span></div></form>;
  const start = <button type="button" className="mma-btn mma-primary mma-sm" onClick={() => setDraft({ doc: null, title: "", body: "" })}>New document</button>;
  if (!doc) return <div className="mma-stack"><p className="mma-muted">No documents in this project yet.</p><div>{start}</div></div>;
  return <div className="mma-split"><nav aria-label="Documents" className="mma-tight">{list.map((entry) => <button key={entry.id} type="button" className="mma-nav" aria-current={entry.id === doc.id ? "page" : undefined} onClick={() => setSelected(entry.id)}><span className="mma-cut">{entry.title}</span></button>)}<div style={{ padding: "8px 12px" }}>{start}</div></nav>
    <section className="mma-stack"><div className="mma-row mma-between"><div><h2>{doc.title}</h2><p className="mma-small mma-muted">Version {doc.version} · {new Date(doc.updated_at).toLocaleString()}</p></div>
      <button type="button" className="mma-btn mma-sm" onClick={() => setDraft({ doc, title: doc.title, body: doc.body })}>Edit</button></div>
      {doc.body ? <MarkdownBlock content={doc.body} /> : <p className="mma-muted">Empty document.</p>}</section></div>;
}

export function MallardDeskPage({ context }: PluginPageProps) {
  const companyId = context.companyId ?? "";
  const overview = usePluginData<Overview>("overview", { companyId });
  const connecting = useConnectReturn(companyId, overview.refresh);
  const createProject = usePluginAction("create-project"), change = useChange();
  const key = `mallarddesk-project:${companyId}`;
  const [chosen, setChosen] = useState<string | null>(() => { try { return localStorage.getItem(key); } catch { return null; } });
  const [tab, setTab] = useState<"tickets" | "docs">("tickets"), [name, setName] = useState<string | null>(null);
  useEffect(() => { try { if (chosen) localStorage.setItem(key, chosen); } catch { /* Only a convenience. */ } }, [key, chosen]);
  const projects = overview.data?.projects ?? [];
  const project = projects.find(({ id }) => id === chosen) ?? projects[0];
  const add = async (event: FormEvent) => { event.preventDefault(); let made: Project | undefined;
    if (await change.run(async () => { made = await createProject({ companyId, name }) as Project; })) { setChosen(made!.id); setName(null); overview.refresh(); } };
  const adding = name !== null || (overview.data?.available && projects.length === 0);
  return <div className="mma"><style>{styles}</style>
    <header className="mma-row mma-between"><div><h1>MallardDesk</h1><p className="mma-muted">Projects, tickets and documentation{overview.data?.space ? ` for ${overview.data.space}` : ""}.</p></div>
      <div className="mma-row">{overview.data?.available && <DisconnectButton companyId={companyId} onDone={overview.refresh} />}
        {overview.data?.openUrl && <a className="mma-btn mma-sm" href={overview.data.openUrl} target="_blank" rel="noopener noreferrer">Open MallardDesk</a>}</div></header>
    {overview.data?.updates?.problem && <p role="status" className="mma-small mma-muted">MallardDesk can't tell this Paperclip of changes at once. {overview.data.updates.problem} Paperclip still looks every 15 minutes.</p>}
    {connecting.busy ? <p role="status" className="mma-muted">Finishing the connection…</p>
      : overview.loading && !overview.data ? <p className="mma-muted">Loading…</p>
      : overview.error ? <p role="alert">Couldn't open MallardDesk. {problem(overview.error)} <button type="button" className="mma-link" onClick={overview.refresh}>Try again</button></p>
      : overview.data?.needsConnect ? <ConnectForm companyId={companyId} address={overview.data.address} message={connecting.error ?? overview.data.reason} />
      : !overview.data?.available ? <p role="alert">{connecting.error ?? overview.data?.reason} <button type="button" className="mma-link" onClick={overview.refresh}>Try again</button></p>
      : <>{adding ? <form className="mma-row" onSubmit={(event) => void add(event)}><input style={{ maxWidth: 320 }} autoFocus maxLength={120} aria-label="Project name" placeholder="Project name" value={name ?? ""} onChange={(event) => setName(event.target.value)} />
          <button type="submit" className="mma-btn mma-primary" disabled={change.busy || !name?.trim()}>Create project</button>{projects.length > 0 && <button type="button" className="mma-btn" onClick={() => { change.clear(); setName(null); }}>Cancel</button>}{change.error && <p role="alert" className="mma-error">{change.error}</p>}</form>
        : <div className="mma-row"><select className="mma-auto" aria-label="Project" value={project?.id} onChange={(event) => setChosen(event.target.value)}>{projects.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select>
          <button type="button" className="mma-btn" onClick={() => setName("")}>New project</button>{project && <span className="mma-muted">{openCount(project)} open · {project.tasks.done} closed</span>}</div>}
        {project && <><div className="mma-tabs" role="tablist"><button type="button" role="tab" aria-selected={tab === "tickets"} onClick={() => setTab("tickets")}>Tickets</button><button type="button" role="tab" aria-selected={tab === "docs"} onClick={() => setTab("docs")}>Documentation</button></div>
          {tab === "tickets" ? <Tickets key={project.id} companyId={companyId} project={project.id} onChanged={overview.refresh} /> : <Docs key={project.id} companyId={companyId} project={project.id} onChanged={overview.refresh} />}</>}</>}
  </div>;
}
