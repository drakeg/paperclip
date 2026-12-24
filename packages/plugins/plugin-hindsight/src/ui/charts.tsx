import { useState, type ReactNode } from "react";
import type { MemoryInsights } from "../types.js";

const PLOT = { width: 600, height: 250, bottom: 20, top: 16 };
const day = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
export const plural = (count: number, one: string, many: string) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

export function ago(date: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(date)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return minutes < 43_200 ? `${Math.floor(minutes / 1440)}d ago` : new Date(date).toLocaleDateString();
}

export function Panel({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return <section className="mma-card"><div><h2>{title}</h2>{note && <p className="mma-small mma-muted">{note}</p>}</div>{children}</section>;
}

export function ActivityChart({ days }: { days: MemoryInsights["days"] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...days.map(({ memories }) => memories));
  const slot = PLOT.width / Math.max(1, days.length);
  const base = PLOT.height - PLOT.bottom;
  const shown = hover === null ? undefined : days[hover];
  const peak = days.findIndex(({ memories }) => memories === max);
  return <div style={{ position: "relative" }}>
    <svg viewBox={`0 0 ${PLOT.width} ${PLOT.height}`} className="mma-svg" role="img" aria-label={`Memories saved per day over the last ${days.length} days`} onMouseLeave={() => setHover(null)}>
      <line x1={0} x2={PLOT.width} y1={base} y2={base} stroke="var(--border)" />
      {days.map(({ date, memories }, index) => {
        const height = memories / max * (base - PLOT.top), x = index * slot + 1, width = slot - 2, r = Math.min(4, width / 2, height);
        return <g key={date} onMouseEnter={() => setHover(index)}>
          <rect x={index * slot} y={0} width={slot} height={PLOT.height} fill="transparent" />
          {memories > 0 && <path d={`M${x} ${base}V${base - height + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${base}z`} fill="var(--mma-blue)" opacity={hover === null || hover === index ? 1 : 0.45} />}
          {index === peak && memories > 0 && <text x={x + width / 2} y={base - height - 5} textAnchor="middle" style={{ fill: "var(--foreground)" }}>{memories}</text>}
        </g>;
      })}
      {days[0] && <><text x={0} y={PLOT.height - 4}>{day(days[0].date)}</text><text x={PLOT.width} y={PLOT.height - 4} textAnchor="end">Today</text></>}
    </svg>
    {shown && hover !== null && <div role="tooltip" className="mma-tip" style={hover > days.length / 2 ? { right: `${(1 - hover / days.length) * 100}%` } : { left: `${(hover + 1) / days.length * 100}%` }}>
      {shown.memories === 0 ? "Nothing saved" : plural(shown.memories, "memory", "memories")} · {day(shown.date)}
    </div>}
  </div>;
}

export function Bars({ rows, onSelect, color, unit }: { rows: { id: string; name: string; value: number }[]; onSelect: (id: string) => void; color: string; unit: [string, string] }) {
  const max = Math.max(1, ...rows.map(({ value }) => value));
  return <ul>{rows.map((row) => <li key={row.id}><button type="button" className="mma-bar" onClick={() => onSelect(row.id)} aria-label={`${row.name}, ${plural(row.value, ...unit)}`}>
    <span className="mma-cut">{row.name}</span><i style={{ width: `${Math.max(2, row.value / max * 100)}%`, background: color }} /><b>{row.value}</b>
  </button></li>)}</ul>;
}
