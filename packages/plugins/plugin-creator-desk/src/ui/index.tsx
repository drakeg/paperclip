import { useState, type ReactNode } from "react";
import { useHostNavigation, usePluginData, type PluginPageProps, type PluginSidebarProps } from "@paperclipai/plugin-sdk/ui";
import type { Change, Insight, Overview, ReviewVideo } from "../types.js";
import { styles } from "./styles.js";

const problemText = (error: unknown) => error instanceof Error ? error.message : (error as { message?: string } | null)?.message ?? "Something went wrong";
const KINDS: Record<Change["kind"], string> = { upload: "New upload", breakout: "Breaking out", speed: "Speeding up", title: "New title", thumbnail: "New thumbnail" };
const ASKS: Record<Insight["kind"], string> = { question: "Question", request: "Request", problem: "Problem" };
const number = (value: number | null) => value === null ? "–" : value.toLocaleString();
const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
function ago(date: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(date)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return minutes < 43_200 ? `${Math.floor(minutes / 1440)}d ago` : new Date(date).toLocaleDateString();
}
const VideoLink = ({ id, children }: { id: string; children: ReactNode }) => /^[\w-]{11}$/.test(id)
  ? <a href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noopener noreferrer" style={{ color: "inherit" }}>{children}</a> : <>{children}</>;

export function SidebarLink(_props: PluginSidebarProps) {
  const navigation = useHostNavigation();
  return <a {...navigation.linkProps("/creator-desk")} className="flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-foreground/80 transition-colors hover:bg-accent/50 hover:text-foreground" style={{ textDecoration: "none" }}>
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="10" width="18" height="11" rx="2" /><path d="m3 8 17-5M10 13.500v4l3.500-2z" /></svg>
    <span className="flex-1 truncate">Creator Desk</span></a>;
}

function Panel({ title, note, empty, children }: { title: string; note: string; empty: string | null; children: ReactNode }) {
  return <section className="mma-card" aria-label={title}><div><h2>{title}</h2><p className="mma-small mma-muted">{note}</p></div>
    {empty ? <p className="mma-muted">{empty}</p> : <ul className="mma-lines">{children}</ul>}</section>;
}
function why({ focus, clicks, opening }: ReviewVideo): string {
  return [focus.includes("packaging") && clicks?.ok && clicks.ctr !== null && clicks.typical !== undefined && `Title or thumbnail: ${percent(clicks.ctr)} click, ${percent(clicks.typical)} is typical for you`,
    focus.includes("opening") && opening && `Opening: ${percent(opening.watching)} still watching at 30 seconds`].filter(Boolean).join(" · ");
}
const more = (total: number, shown: number) => total > shown ? ` · ${total - shown} more in Creator Desk` : "";

export function CreatorDeskPage({ context }: PluginPageProps) {
  const companyId = context.companyId ?? "";
  const [again, setAgain] = useState(0);
  const { data: view, loading, error, refresh } = usePluginData<Overview>("overview", { companyId, again });
  const data = view?.data;
  const reload = () => setAgain((count) => count + 1);
  return <div className="mma"><style>{styles}</style>
    <header className="mma-row mma-between"><div><h1>Creator Desk</h1>
      <p className="mma-muted">{data?.channel ? `${data.channel.title} on YouTube` : "Your YouTube channel, and what your agents suggest for it."}</p></div>
      {view?.configured && <div className="mma-row">{view.readAt && <span className="mma-small mma-muted">Read {ago(view.readAt)}</span>}
        <button type="button" className="mma-btn mma-sm" disabled={loading} onClick={reload}>{loading ? "Reading…" : "Refresh"}</button></div>}</header>
    {loading && !view ? <p className="mma-muted">Loading…</p>
      : error ? <p role="alert">Couldn't open this page. {problemText(error)} <button type="button" className="mma-link" onClick={refresh}>Try again</button></p>
      : !view ? null : <>
        {!view.configured && <section className="mma-card"><h2>Connect Creator Desk</h2><ol style={{ margin: 0, paddingLeft: 20 }}>
          <li>In Creator Desk on this computer, open Settings, then AI agents, and turn on access.</li>
          <li>Create a key named Paperclip that may read and suggest. Copy it.</li>
          <li>In Paperclip, open Settings, then Plugins, then Creator Desk, and add the key.</li></ol></section>}
        {view.problem && <p role="alert">{view.problem}.</p>}
        {data && <div className="mma-tiles">{([["Subscribers", number(data.channel?.subscribers ?? null)], ["Views", number(data.channel?.views ?? null)], ["Videos", number(data.channel?.videos ?? null)], ["Videos to review", number(data.review.total)]] as const)
          .map(([label, value]) => <div key={label} className="mma-card"><span className="mma-muted">{label}</span><span className="mma-number">{value}</span></div>)}</div>}
        <Panel title="Suggested by your agents" note="Nothing is published. Review ideas in Creator Desk under Projects, and video text under Optimize, Saved versions."
          empty={view.proposals.length ? null : "No suggestions yet. Install the Creator Desk connection for the agents that should work on the channel."}>
          {view.proposals.slice(0, 10).map((item) => <li key={`${item.at}${item.title}`}><p className="mma-text">{item.title}</p>
            <p className="mma-small mma-muted">{item.agent} · {item.kind === "idea" ? "Video idea" : <>Text for <VideoLink id={item.videoId ?? ""}>a video</VideoLink></>} · {ago(item.at)}</p></li>)}</Panel>
        {data && <div className="mma-pair">
          <Panel title="Videos to review" note={`Stand out from your own similar videos${more(data.review.total, data.review.videos.length)}`} empty={data.review.videos.length ? null : "Nothing stands out, or there is too little data yet."}>
            {data.review.videos.map((video) => <li key={video.videoId}><p className="mma-text"><VideoLink id={video.videoId}>{video.title}</VideoLink></p><p className="mma-small mma-muted">{why(video)}</p></li>)}</Panel>
          <Panel title="What viewers ask for" note={data.asked.topics.length ? `Often mentioned: ${data.asked.topics.slice(0, 4).map(({ phrase }) => phrase).join(", ")}` : `From saved comments${more(data.asked.total, data.asked.insights.length)}`} empty={data.asked.insights.length ? null : "Nothing found in the saved comments."}>
            {data.asked.insights.map((item) => <li key={item.threadId + item.kind}><p className="mma-clamp">{item.text}</p><p className="mma-small mma-muted">{ASKS[item.kind]} · {ago(item.publishedAt)}</p></li>)}</Panel>
          <Panel title="Competitor changes" note={`From the last 30 days${more(data.changes.total, data.changes.changes.length)}`} empty={data.changes.changes.length ? null : "No changes noticed yet."}>
            {data.changes.changes.map((item) => <li key={item.videoId + item.kind + item.noticedAt}><p className="mma-text">{KINDS[item.kind]}: <VideoLink id={item.videoId}>{item.title}</VideoLink></p>
              {item.titleBefore && <p className="mma-small">Was: {item.titleBefore}</p>}<p className="mma-small mma-muted">{[item.channel, ago(item.noticedAt)].filter(Boolean).join(" · ")}</p></li>)}</Panel>
          <Panel title="Video ideas" note={`Saved in Creator Desk${more(data.ideas.total, data.ideas.ideas.length)}`} empty={data.ideas.ideas.length ? null : "No ideas saved yet."}>
            {data.ideas.ideas.map((idea) => <li key={idea.id}><p className="mma-text">{idea.title}</p><p className="mma-small mma-muted">{idea.next ? `Next: ${idea.next}` : "Ready"} · {ago(idea.updatedAt)}</p></li>)}</Panel>
        </div>}</>}
  </div>;
}
