import { useMemo, useState, type KeyboardEvent } from "react";
import type { MemoryInsights, MemoryMapNode } from "../types.js";
import { layoutMemoryMap, MAP_HEIGHT, MAP_WIDTH, shortLabel, visibleLabels } from "./map-layout.js";
import { plural } from "./charts.js";

const COLOR: Record<MemoryMapNode["kind"], string> = { company: "var(--foreground)", agent: "var(--mma-blue)", project: "var(--mma-orange)",
  knowledge: "var(--mma-green)", document: "var(--mma-green)", topic: "var(--muted-foreground)" };
const LEGEND = [["company", "Company"], ["agent", "Agent"], ["project", "Project"], ["document", "Documents"], ["topic", "Topic"]] as const;

function describe(node: MemoryMapNode, links: number): string {
  if (node.kind === "topic") return `${plural(node.size, "memory", "memories")}, known in ${plural(links, "place", "places")}. Click to search.`;
  if (node.kind === "document") return "Document. Click to open its collection.";
  return `${node.kind === "knowledge" ? plural(node.size, "document", "documents") : plural(node.size, "memory", "memories")}. Click to open.`;
}

export function MemoryMap({ map, onOpenSpace, onSearch }: { map: MemoryInsights["map"]; onOpenSpace: (spaceId: string) => void; onSearch: (topic: string) => void }) {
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
  const open = (node: MemoryMapNode) => node.spaceId ? onOpenSpace(node.spaceId) : onSearch(node.label);
  const kinds = new Set<string>(nodes.map(({ kind }) => kind === "knowledge" ? "document" : kind));
  if (nodes.length === 0) return <p className="mma-muted">Nothing to draw yet. The map fills in as the team saves memories.</p>;
  return <section aria-label="Memory map" className="mma-stack">
    <div className="mma-row mma-small mma-muted">{LEGEND.filter(([kind]) => kinds.has(kind)).map(([kind, label]) => <span key={kind} className="mma-row" style={{ gap: 6 }}>
      <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="5" fill={COLOR[kind]} /></svg>{label}</span>)}</div>
    <div className="mma-card" style={{ padding: 0, overflowX: "auto" }}>
      <svg viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} className="mma-svg" style={{ minWidth: 640 }} role="group" aria-label="What each part of the company knows, joined by topic" onMouseLeave={() => setActiveId(null)}>
        {map.edges.map(({ from, to }) => {
          const a = byId.get(from), b = byId.get(to);
          if (!a || !b) return null;
          const on = !!active && (from === active.id || to === active.id);
          return <line key={`${from}|${to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={on ? 2 : 1} stroke={on ? "var(--foreground)" : "var(--muted-foreground)"} opacity={on ? 1 : active ? 0.12 : 0.4} />;
        })}
        {nodes.map((node) => <g key={node.id} role="button" tabIndex={0} aria-label={`${node.label}. ${describe(node, neighbours.get(node.id)?.size ?? 0)}`}
          style={{ cursor: "pointer", outline: "none" }} opacity={lit(node.id) ? 1 : 0.2}
          onMouseEnter={() => setActiveId(node.id)} onFocus={() => setActiveId(node.id)} onBlur={() => setActiveId(null)} onClick={() => open(node)}
          onKeyDown={(event: KeyboardEvent) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(node); } }}>
          <circle cx={node.x} cy={node.y} r={Math.max(node.r + 6, 14)} fill="transparent" />
          <circle cx={node.x} cy={node.y} r={node.r} strokeWidth={2} fill={COLOR[node.kind]} stroke={node.id === activeId ? "var(--foreground)" : "var(--card)"} />
          {(labels.has(node.id) || (active && lit(node.id))) && <text x={node.x} y={node.y + node.r + 14} textAnchor="middle" strokeWidth={4} paintOrder="stroke"
            style={{ pointerEvents: "none", stroke: "var(--card)", ...(node.kind === "topic" || node.kind === "document" ? {} : { fill: "var(--foreground)", fontSize: 14, fontWeight: 500 }) }}>{shortLabel(node.label)}</text>}
        </g>)}
      </svg>
    </div>
    <p className="mma-muted" aria-live="polite" style={{ minHeight: 21 }}>{active ? <><strong>{active.label}</strong> · {describe(active, near?.size ?? 0)}</>
      : `Point at anything to see what it connects to.${map.hiddenTopics > 0 ? ` ${map.hiddenTopics} less common topics are not drawn.` : ""}`}</p>
  </section>;
}
