import { useState, type FormEvent } from "react";
import { useHostNavigation, usePluginAction, usePluginData, type PluginPageProps, type PluginSidebarProps } from "@paperclipai/plugin-sdk/ui";
import type { MemoryInsights, MemoryItem, MemoryOverview, MemoryPage as Page, MemorySpace, MemorySpaceKind } from "../types.js";
import { ActivityChart, ago, Bars, Panel, plural } from "./charts.js";
import { MemoryMap } from "./map.js";
import { styles } from "./styles.js";

const GROUPS: [MemorySpaceKind, string][] = [["company", "Company"], ["agent", "Agents"], ["project", "Projects"], ["knowledge", "Documents"]];
const ABOUT: Record<MemorySpaceKind, string> = { company: "Rules and facts every agent can use.", agent: "Lessons only this agent uses.",
  project: "Lessons for everyone working on this project.", knowledge: "Documents agents can search inside. Edit them where they came from." };
const problem = (error: unknown) => error instanceof Error ? error.message : (error as { message?: string } | null)?.message ?? "Something went wrong";

export function SidebarLink(_props: PluginSidebarProps) {
  const navigation = useHostNavigation();
  return <a {...navigation.linkProps("/hindsight")} className="flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-foreground/80 transition-colors hover:bg-accent/50 hover:text-foreground" style={{ textDecoration: "none" }}>
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="3" /><circle cx="5" cy="6" r="2" /><circle cx="19" cy="7" r="2" /><circle cx="7" cy="19" r="2" /><path d="m9.8 10-3.3-2.6M14.6 10.6l2.7-2.3M10.3 14.5l-2.1 2.8" /></svg>
    <span className="flex-1 truncate">Memory</span></a>;
}

function Row({ item, showSpace, onForget }: { item: MemoryItem; showSpace: boolean; onForget?: () => Promise<void> }) {
  const [state, setState] = useState<"idle" | "asking" | "busy">("idle");
  return <li className="mma-row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
    <div className="mma-grow mma-tight"><p className="mma-text">{item.text}</p>
      <p className="mma-small mma-muted">{[showSpace ? item.spaceName : null, item.savedAt ? `saved ${ago(item.savedAt)}` : null].filter(Boolean).join(" · ")}</p></div>
    {onForget && (state === "idle" ? <button type="button" className="mma-btn mma-sm" onClick={() => setState("asking")}>Forget</button> : <>
      <button type="button" className="mma-btn mma-sm mma-danger" disabled={state === "busy"} onClick={() => { setState("busy"); void onForget().finally(() => setState("idle")); }}>Forget</button>
      <button type="button" className="mma-btn mma-sm" onClick={() => setState("idle")}>Keep</button></>)}
  </li>;
}

function Overview({ spaces, insights, onSpace, onSearch }: { spaces: MemorySpace[]; insights: MemoryInsights | null; onSpace: (id: string) => void; onSearch: (topic: string) => void }) {
  const knowledge = spaces.filter(({ kind }) => kind === "knowledge"), others = spaces.filter(({ kind }) => kind !== "knowledge");
  const sum = (values: (number | undefined)[]) => values.reduce<number>((total, value) => total + (value ?? 0), 0);
  const passages = knowledge.every(({ passageCount }) => passageCount !== undefined);
  const quiet = others.filter(({ kind, count }) => kind === "agent" && count === 0).map(({ name }) => name);
  const tiles: [string, number | undefined, string][] = [
    ["Memories", sum(others.map(({ count }) => count)), insights ? `${sum(insights.days.slice(-7).map(({ memories }) => memories))} saved this week` : ""],
    ["Topics", insights ? insights.map.nodes.filter(({ kind }) => kind === "topic").length + insights.map.hiddenTopics : undefined, "People, tools and tasks mentioned"],
    ["Documents", sum(knowledge.map(({ count }) => count)), plural(knowledge.length, "collection", "collections")],
    ["Searchable passages", passages ? sum(knowledge.map(({ passageCount }) => passageCount)) : undefined, "Pieces agents can look up"]];
  const holders = others.filter(({ count }) => count > 0).sort((a, b) => b.count - a.count);
  return <div className="mma-stack">
    <div className="mma-tiles">{tiles.map(([label, value, note]) => <div key={label} className="mma-card"><span className="mma-muted">{label}</span>
      <span className="mma-number">{value === undefined ? "–" : value.toLocaleString()}</span><span className="mma-small mma-muted">{note}</span></div>)}</div>
    <div className="mma-pair">
      <Panel title="Memories saved" note="Per day, last 30 days">{insights ? <ActivityChart days={insights.days} /> : <p className="mma-muted">Loading…</p>}</Panel>
      <Panel title="Latest">{!insights ? <p className="mma-muted">Loading…</p> : insights.recent.length === 0 ? <p className="mma-muted">Nothing saved yet.</p>
        : <ul className="mma-lines">{insights.recent.slice(0, 4).map((item) => <li key={`${item.spaceId}:${item.id}`}><p className="mma-clamp">{item.text}</p>
          <p className="mma-small mma-muted">{item.spaceName}{item.savedAt && ` · ${ago(item.savedAt)}`}</p></li>)}</ul>}</Panel>
      <Panel title="Who remembers what" note={quiet.length ? `Nothing saved yet: ${quiet.join(", ")}` : "Memories by agent and project"}>
        {holders.length === 0 ? <p className="mma-muted">Nobody has saved anything yet.</p> : <Bars rows={holders.map(({ id, name, count }) => ({ id, name, value: count }))} onSelect={onSpace} color="var(--mma-blue)" unit={["memory", "memories"]} />}</Panel>
      <Panel title="Document collections" note={passages ? "Searchable passages in each" : "Documents in each"}>{knowledge.length === 0 ? <p className="mma-muted">No documents yet.</p>
        : <Bars rows={knowledge.map(({ id, name, count, passageCount }) => ({ id, name, value: passages ? passageCount ?? 0 : count })).sort((a, b) => b.value - a.value)} onSelect={onSpace} color="var(--mma-green)" unit={passages ? ["passage", "passages"] : ["document", "documents"]} />}</Panel>
    </div>
    {insights && insights.topics.length > 0 && <Panel title="Common topics" note="Click one to search for it"><ul className="mma-chips">{insights.topics.map((topic) => <li key={topic.name}>
      <button type="button" className="mma-chip" onClick={() => onSearch(topic.name)}>{topic.name}{topic.count > 1 && <span className="mma-muted"> {topic.count}</span>}</button></li>)}</ul></Panel>}
  </div>;
}

function Browse({ companyId, spaces, spaceId, query, onSpace, onClear, onChanged }: { companyId: string; spaces: MemorySpace[]; spaceId: string; query: string; onSpace: (id: string) => void; onClear: () => void; onChanged: () => void }) {
  const space = spaces.find(({ id }) => id === spaceId) ?? spaces[0];
  const [offset, setOffset] = useState(0);
  const page = usePluginData<Page>(query ? "search" : "items", query ? { companyId, query } : { companyId, space: space?.id ?? "company", offset });
  const saveAction = usePluginAction("save"), forgetAction = usePluginAction("forget");
  const [draft, setDraft] = useState(""), [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const select = (id: string) => { setOffset(0); setNotice(null); onSpace(id); };
  const save = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setNotice(null);
    try { await saveAction({ companyId, space: space!.id, text: draft.trim() }); setDraft(""); setNotice({ error: false, text: "Saved. It shows here after a minute or two." }); }
    catch (error) { setNotice({ error: true, text: problem(error) }); } finally { setBusy(false); }
  };
  const forget = async (item: MemoryItem) => {
    try { await forgetAction({ companyId, space: item.spaceId, item: item.id }); page.refresh(); onChanged(); }
    catch (error) { setNotice({ error: true, text: `Couldn't forget that. ${problem(error)}` }); }
  };
  const items = page.data?.items ?? [], total = page.data?.total ?? 0;
  return <div className="mma-split">
    <nav aria-label="Memory spaces">{GROUPS.map(([kind, label]) => { const group = spaces.filter((entry) => entry.kind === kind);
      return group.length > 0 && <div key={kind}><div className="mma-small mma-muted" style={{ padding: "12px 12px 4px" }}>{label}</div>{group.map((entry) =>
        <button key={entry.id} type="button" className="mma-nav" aria-current={!query && entry.id === space?.id ? "page" : undefined} onClick={() => select(entry.id)}>
          <span className="mma-grow mma-cut">{entry.name}</span>{entry.count > 0 && <span className="mma-small mma-muted">{entry.count}</span>}</button>)}</div>; })}</nav>
    <section aria-label="Memories" className="mma-stack">
      {query ? <div className="mma-row mma-between"><h2>Results for “{query}”</h2><button type="button" className="mma-btn mma-sm" onClick={onClear}>Clear</button></div>
        : space && <div><h2>{space.name}</h2><p className="mma-muted">{ABOUT[space.kind]}</p></div>}
      {!query && space && space.kind !== "knowledge" && <form className="mma-stack" style={{ gap: 8 }} onSubmit={(event) => void save(event)}>
        <textarea rows={2} maxLength={3000} aria-label="New memory" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Add something worth remembering. Leave out passwords and keys." />
        <div className="mma-row"><button type="submit" className="mma-btn mma-sm mma-primary" disabled={busy || draft.trim().length < 3}>Remember this</button></div></form>}
      {notice && <p role={notice.error ? "alert" : "status"} className={`mma-small ${notice.error ? "mma-error" : "mma-muted"}`}>{notice.text}</p>}
      {page.error ? <p role="alert">Couldn't load memories. <button type="button" className="mma-link" onClick={page.refresh}>Try again</button></p>
        : page.loading && !page.data ? <p className="mma-muted">Loading…</p> : items.length === 0 ? <p className="mma-muted">{query ? "Nothing found." : "Nothing saved here yet."}</p>
        : <ul className="mma-lines">{items.map((item) => <Row key={`${item.spaceId}:${item.id}`} item={item} showSpace={!!query} onForget={item.kind === "memory" ? () => forget(item) : undefined} />)}</ul>}
      {!query && total > 50 && <div className="mma-row"><button type="button" className="mma-btn mma-sm" disabled={offset === 0 || page.loading} onClick={() => setOffset(offset - 50)}>Newer</button>
        <span className="mma-small mma-muted">{offset + 1}–{Math.min(total, offset + 50)} of {total}</span><button type="button" className="mma-btn mma-sm" disabled={offset + 50 >= total || page.loading} onClick={() => setOffset(offset + 50)}>Older</button></div>}
    </section></div>;
}

export function MemoryPage({ context }: PluginPageProps) {
  const companyId = context.companyId ?? "";
  const overview = usePluginData<MemoryOverview>("overview", { companyId });
  const ready = overview.data?.available === true;
  const insights = usePluginData<MemoryInsights>("insights", { companyId });
  const [view, setView] = useState<"overview" | "map" | "browse">("overview");
  const [spaceId, setSpaceId] = useState("company"), [query, setQuery] = useState(""), [draft, setDraft] = useState("");
  const search = (value: string) => { setQuery(value); setDraft(value); if (value) setView("browse"); };
  const open = (id: string) => { search(""); setSpaceId(id); setView("browse"); };
  const settingsNote = "Settings are under Settings, then Plugins, then Hindsight Memory.";
  return <div className="mma"><style>{styles}</style>
    <header className="mma-row mma-between"><div><h1>Memory</h1><p className="mma-muted">What the team has learned, and the documents agents can search.</p></div>
      {overview.data?.consoleUrl && <a className="mma-btn mma-sm" href={overview.data.consoleUrl} target="_blank" rel="noopener noreferrer">Open Hindsight</a>}</header>
    {overview.loading && !overview.data ? <p className="mma-muted">Loading…</p>
      : overview.error ? <p role="alert">Couldn't open memory. {problem(overview.error)} <button type="button" className="mma-link" onClick={overview.refresh}>Try again</button></p>
      : !overview.data?.configured ? <p className="mma-muted">Memory isn't set up. Add the address of your Hindsight service. {settingsNote}</p>
      : !ready ? <p role="alert">Hindsight isn't answering. Agents keep working without it. {settingsNote} <button type="button" className="mma-link" onClick={() => { overview.refresh(); insights.refresh(); }}>Try again</button></p>
      : <><form role="search" className="mma-row" style={{ flexWrap: "nowrap" }} onSubmit={(event) => { event.preventDefault(); search(draft.trim()); }}>
          <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Search everything the team remembers" aria-label="Search memory" /><button type="submit" className="mma-btn">Search</button></form>
        <div className="mma-tabs" role="tablist">{(["overview", "map", "browse"] as const).map((entry) => <button key={entry} type="button" role="tab" aria-selected={view === entry} onClick={() => { search(""); setView(entry); }}>{entry[0]!.toUpperCase() + entry.slice(1)}</button>)}</div>
        {view !== "browse" && insights.error && <p role="alert">Couldn't load the charts. <button type="button" className="mma-link" onClick={insights.refresh}>Try again</button></p>}
        {view === "overview" && <Overview spaces={overview.data.spaces} insights={insights.data ?? null} onSpace={open} onSearch={search} />}
        {view === "map" && (insights.data ? <MemoryMap map={insights.data.map} onOpenSpace={open} onSearch={search} /> : !insights.error && <p className="mma-muted">Loading…</p>)}
        {view === "browse" && <Browse companyId={companyId} spaces={overview.data.spaces} spaceId={spaceId} query={query} onSpace={open} onClear={() => search("")} onChanged={() => { overview.refresh(); insights.refresh(); }} />}</>}
  </div>;
}
