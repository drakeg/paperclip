import { useMemo, useState, type KeyboardEvent } from "react";
import type { CompanyMemoryInsights, CompanyMemoryMapNode } from "@paperclipai/shared";
import { layoutMemoryMap, MAP_HEIGHT, MAP_WIDTH, shortLabel, visibleLabels } from "../lib/memory-map-layout";
import { cn } from "../lib/utils";

const FILL: Record<CompanyMemoryMapNode["kind"], string> = {
  company: "fill-foreground", agent: "fill-(--memory-agent)", project: "fill-(--memory-project)",
  knowledge: "fill-(--memory-document)", document: "fill-(--memory-document)", topic: "fill-muted-foreground",
};
const LEGEND: { kind: CompanyMemoryMapNode["kind"]; label: string }[] = [
  { kind: "company", label: "Company" }, { kind: "agent", label: "Agent" }, { kind: "project", label: "Project" },
  { kind: "document", label: "Documents" }, { kind: "topic", label: "Topic" },
];

function describe(node: CompanyMemoryMapNode, links: number): string {
  if (node.kind === "topic") return `${node.size} ${node.size === 1 ? "memory" : "memories"}, known in ${links} ${links === 1 ? "place" : "places"}. Click to search.`;
  if (node.kind === "document") return "Document. Click to open its collection.";
  const [one, many] = node.kind === "knowledge" ? ["document", "documents"] : ["memory", "memories"];
  return `${node.size} ${node.size === 1 ? one : many}. Click to open.`;
}

export function MemoryMap({ map, onOpenSpace, onSearch }: {
  map: CompanyMemoryInsights["map"]; onOpenSpace: (spaceId: string) => void; onSearch: (topic: string) => void;
}) {
  const nodes = useMemo(() => layoutMemoryMap(map.nodes, map.edges), [map]);
  const labels = useMemo(() => visibleLabels(nodes), [nodes]);
  const byId = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const neighbours = useMemo(() => {
    const result = new Map<string, Set<string>>(nodes.map((node) => [node.id, new Set<string>()]));
    for (const { from, to } of map.edges) { result.get(from)?.add(to); result.get(to)?.add(from); }
    return result;
  }, [nodes, map.edges]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const active = activeId ? byId.get(activeId) : undefined;
  const near = active ? neighbours.get(active.id) : undefined;
  const lit = (id: string) => !active || id === active.id || !!near?.has(id);
  const open = (node: CompanyMemoryMapNode) => node.spaceId ? onOpenSpace(node.spaceId) : onSearch(node.label);
  const kinds = new Set<CompanyMemoryMapNode["kind"]>(nodes.map(({ kind }) => kind === "knowledge" ? "document" : kind));

  if (nodes.length === 0) return <p className="text-sm text-muted-foreground">Nothing to draw yet. The map fills in as the team saves memories.</p>;
  return (
    <section aria-label="Memory map" className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {LEGEND.filter(({ kind }) => kinds.has(kind)).map(({ kind, label }) => <span key={kind} className="flex items-center gap-1.5">
          <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden="true"><circle cx="5" cy="5" r="5" className={FILL[kind]} /></svg>{label}
        </span>)}
      </div>
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <svg viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} className="block h-auto w-full min-w-160" role="group" aria-label="What each part of the company knows, joined by topic" onMouseLeave={() => setActiveId(null)}>
          {map.edges.map(({ from, to }) => {
            const a = byId.get(from), b = byId.get(to);
            if (!a || !b) return null;
            const on = !!active && (from === active.id || to === active.id);
            return <line key={`${from}|${to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={on ? 2 : 1}
              className={cn("transition-opacity motion-reduce:transition-none", on ? "stroke-foreground" : "stroke-muted-foreground/45", active && !on && "opacity-30")} />;
          })}
          {nodes.map((node) => <g key={node.id} role="button" tabIndex={0} aria-label={`${node.label}. ${describe(node, neighbours.get(node.id)?.size ?? 0)}`}
            className={cn("cursor-pointer outline-none transition-opacity motion-reduce:transition-none", !lit(node.id) && "opacity-20")}
            onMouseEnter={() => setActiveId(node.id)} onFocus={() => setActiveId(node.id)} onBlur={() => setActiveId(null)}
            onClick={() => open(node)} onKeyDown={(event: KeyboardEvent) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(node); } }}>
            <circle cx={node.x} cy={node.y} r={Math.max(node.r + 6, 14)} fill="transparent" />
            <circle cx={node.x} cy={node.y} r={node.r} strokeWidth={2} className={cn(FILL[node.kind], node.id === activeId ? "stroke-foreground" : "stroke-card")} />
            {(labels.has(node.id) || (active && lit(node.id))) && <text x={node.x} y={node.y + node.r + 14} textAnchor="middle" strokeWidth={4} paintOrder="stroke"
              className={cn("pointer-events-none stroke-card", node.kind === "topic" || node.kind === "document" ? "fill-muted-foreground text-xs" : "fill-foreground text-sm font-medium")}>{shortLabel(node.label)}</text>}
          </g>)}
        </svg>
      </div>
      <p className="min-h-5 text-sm text-muted-foreground" aria-live="polite">
        {active ? <><span className="font-medium text-foreground">{active.label}</span> · {describe(active, near?.size ?? 0)}</>
          : `Point at anything to see what it connects to.${map.hiddenTopics > 0 ? ` ${map.hiddenTopics} less common topics are not drawn.` : ""}`}
      </p>
    </section>
  );
}
