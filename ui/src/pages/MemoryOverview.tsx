import { useState, type ReactNode } from "react";
import { BrainCircuit, FileText, Layers, Tags } from "lucide-react";
import type { CompanyMemoryInsights, CompanyMemorySpace } from "@paperclipai/shared";
import { Card, CardContent } from "../components/ui/card";
import { timeAgo } from "../lib/timeAgo";

export function summarizeMemory(spaces: readonly CompanyMemorySpace[]) {
  const knowledge = spaces.filter((space) => space.kind === "knowledge");
  return { knowledge, documents: knowledge.reduce((sum, space) => sum + space.count, 0),
    memories: spaces.filter((space) => space.kind !== "knowledge").reduce((sum, space) => sum + space.count, 0),
    passages: knowledge.every((space) => space.passageCount !== undefined) ? knowledge.reduce((sum, space) => sum + (space.passageCount ?? 0), 0) : null };
}

const day = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const plural = (count: number, one: string, many: string) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

function Panel({ title, note, children, className }: { title: string; note?: ReactNode; children: ReactNode; className?: string }) {
  return <Card className={className}><CardContent className="flex h-full flex-col gap-4">
    <div><h2 className="font-semibold">{title}</h2>{note && <p className="text-xs text-muted-foreground">{note}</p>}</div>{children}
  </CardContent></Card>;
}

const PLOT = { width: 600, height: 250, bottom: 20, top: 16 };

export function ActivityChart({ days }: { days: CompanyMemoryInsights["days"] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...days.map(({ memories }) => memories));
  const slot = PLOT.width / Math.max(1, days.length);
  const base = PLOT.height - PLOT.bottom;
  const shown = hover === null ? null : days[hover];
  return <div className="relative">
    <svg viewBox={`0 0 ${PLOT.width} ${PLOT.height}`} className="block h-auto w-full" role="img" aria-label={`Memories saved per day over the last ${days.length} days`} onMouseLeave={() => setHover(null)}>
      <line x1={0} x2={PLOT.width} y1={base} y2={base} className="stroke-border" />
      {days.map(({ date, memories }, index) => {
        const height = memories / max * (base - PLOT.top);
        const x = index * slot + 1, width = slot - 2, r = Math.min(4, width / 2, height);
        return <g key={date} onMouseEnter={() => setHover(index)}>
          <rect x={index * slot} y={0} width={slot} height={PLOT.height} fill="transparent" />
          {memories > 0 && <path d={`M${x} ${base}V${base - height + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${base}z`}
            className="fill-(--memory-agent) transition-opacity motion-reduce:transition-none" opacity={hover === null || hover === index ? 1 : 0.45} />}
          {memories === max && days.findIndex((entry) => entry.memories === max) === index && memories > 0 &&
            <text x={x + width / 2} y={base - height - 5} textAnchor="middle" className="fill-foreground text-xs font-medium">{memories}</text>}
        </g>;
      })}
      {days.length > 0 && <>
        <text x={0} y={PLOT.height - 4} className="fill-muted-foreground text-xs">{day(days[0]!.date)}</text>
        <text x={PLOT.width} y={PLOT.height - 4} textAnchor="end" className="fill-muted-foreground text-xs">Today</text>
      </>}
    </svg>
    {shown && hover !== null && <div role="tooltip" className="pointer-events-none absolute top-0 rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm"
      style={hover > days.length / 2 ? { right: `${(1 - hover / days.length) * 100}%` } : { left: `${(hover + 1) / days.length * 100}%` }}>
      <span className="font-medium">{shown.memories === 0 ? "Nothing saved" : plural(shown.memories, "memory", "memories")}</span> · {day(shown.date)}
    </div>}
  </div>;
}

function Bars({ rows, onSelect, fill, unit }: { rows: { id: string; name: string; value: number }[]; onSelect: (id: string) => void; fill: string; unit: [string, string] }) {
  const max = Math.max(1, ...rows.map(({ value }) => value));
  return <ul className="space-y-1">{rows.map((row) => <li key={row.id}>
    <button type="button" onClick={() => onSelect(row.id)} aria-label={`${row.name}, ${plural(row.value, ...unit)}`}
      className="grid w-full grid-cols-[8rem_1fr_2.5rem] items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
      <span className="truncate">{row.name}</span>
      <span className="h-2"><span className={`block h-full rounded-r-sm ${fill}`} style={{ width: `${Math.max(2, row.value / max * 100)}%` }} /></span>
      <span className="text-right text-muted-foreground tabular-nums">{row.value}</span>
    </button></li>)}</ul>;
}

export function MemoryOverview({ spaces, insights, onSelect, onSearch }: {
  spaces: readonly CompanyMemorySpace[]; insights: CompanyMemoryInsights | undefined; onSelect: (id: string) => void; onSearch: (topic: string) => void;
}) {
  const { knowledge, documents, memories, passages } = summarizeMemory(spaces);
  const holders = spaces.filter((space) => space.kind !== "knowledge" && space.count > 0).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const quiet = spaces.filter((space) => space.kind === "agent" && space.count === 0).map(({ name }) => name);
  const week = insights?.days.slice(-7).reduce((sum, entry) => sum + entry.memories, 0);
  const topicCount = insights ? insights.map.nodes.filter(({ kind }) => kind === "topic").length + insights.map.hiddenTopics : undefined;
  const tiles = [
    { label: "Memories", value: memories, note: week === undefined ? "" : `${week} saved this week`, Icon: BrainCircuit },
    { label: "Topics", value: topicCount, note: "People, tools and tasks mentioned", Icon: Tags },
    { label: "Documents", value: documents, note: `${plural(knowledge.length, "collection", "collections")}`, Icon: FileText },
    { label: "Searchable passages", value: passages ?? undefined, note: "Pieces agents can look up", Icon: Layers },
  ];
  return <div className="space-y-4">
    <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">{tiles.map(({ label, value, note, Icon }) => <Card key={label}><CardContent className="space-y-1">
      <div className="flex items-center gap-2 text-sm text-muted-foreground"><Icon className="size-4 shrink-0" aria-hidden="true" />{label}</div>
      <div className="text-3xl font-semibold">{value === undefined ? "–" : value.toLocaleString()}</div>
      <p className="text-xs text-muted-foreground">{note}</p>
    </CardContent></Card>)}</div>
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Memories saved" note="Per day, last 30 days">{insights ? <ActivityChart days={insights.days} /> : <p className="text-sm text-muted-foreground">Loading…</p>}</Panel>
      <Panel title="Latest">
        {!insights ? <p className="text-sm text-muted-foreground">Loading…</p> : insights.recent.length === 0 ? <p className="text-sm text-muted-foreground">Nothing saved yet.</p>
          : <ul className="-my-2 divide-y divide-border">{insights.recent.slice(0, 4).map((item) => <li key={`${item.spaceId}:${item.id}`} className="py-2">
            <p className="line-clamp-2 text-sm">{item.text}</p>
            <p className="text-xs text-muted-foreground">{item.spaceName}{item.savedAt && ` · ${timeAgo(item.savedAt)}`}</p>
          </li>)}</ul>}
      </Panel>
      <Panel title="Who remembers what" note={quiet.length > 0 ? `Nothing saved yet: ${quiet.join(", ")}` : "Memories by agent and project"}>
        {holders.length === 0 ? <p className="text-sm text-muted-foreground">Nobody has saved anything yet.</p>
          : <Bars rows={holders.map(({ id, name, count }) => ({ id, name, value: count }))} onSelect={onSelect} fill="bg-(--memory-agent)" unit={["memory", "memories"]} />}
      </Panel>
      <Panel title="Document collections" note={passages === null ? "Documents in each" : "Searchable passages in each"}>
        {knowledge.length === 0 ? <p className="text-sm text-muted-foreground">No documents yet.</p>
          : <Bars rows={knowledge.map((space) => ({ id: space.id, name: space.name, value: passages === null ? space.count : space.passageCount ?? 0 })).sort((a, b) => b.value - a.value)}
            onSelect={onSelect} fill="bg-(--memory-document)" unit={passages === null ? ["document", "documents"] : ["passage", "passages"]} />}
      </Panel>
    </div>
    {insights && insights.topics.length > 0 && <Panel title="Common topics" note="Click one to search for it">
      <ul className="flex flex-wrap gap-2">{insights.topics.map((topic) => <li key={topic.name}>
        <button type="button" onClick={() => onSearch(topic.name)} className="rounded-full border border-border px-3 py-1 text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
          {topic.name}{topic.count > 1 && <span className="ml-1.5 text-muted-foreground tabular-nums">{topic.count}</span>}
        </button></li>)}</ul>
    </Panel>}
  </div>;
}
