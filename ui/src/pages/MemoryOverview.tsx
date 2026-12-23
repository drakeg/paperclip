import { BrainCircuit, ExternalLink, Database, FileText, Users } from "lucide-react";
import type { CompanyMemorySpace } from "@paperclipai/shared";
import { Card, CardContent } from "../components/ui/card";
import { buttonVariants } from "../components/ui/button";

export function summarizeMemory(spaces: readonly CompanyMemorySpace[]) {
  const knowledge = spaces.filter((space) => space.kind === "knowledge");
  return { knowledge, documents: knowledge.reduce((sum, space) => sum + space.count, 0),
    memories: spaces.filter((space) => space.kind !== "knowledge").reduce((sum, space) => sum + space.count, 0),
    passages: knowledge.every((space) => space.passageCount !== undefined) ? knowledge.reduce((sum, space) => sum + (space.passageCount ?? 0), 0) : null };
}

export function MemoryOverview({ spaces, onSelect }: { spaces: readonly CompanyMemorySpace[]; onSelect: (id: string) => void }) {
  const { knowledge, documents, memories, passages } = summarizeMemory(spaces);
  const max = Math.max(1, ...knowledge.map((space) => passages === null ? space.count : (space.passageCount ?? 0)));
  const metrics = [{ label: "Memory facts", value: memories, Icon: BrainCircuit }, { label: "Knowledge banks", value: knowledge.length, Icon: Database }, { label: "Documents", value: documents, Icon: FileText }, { label: "Indexed passages", value: passages, Icon: Users }];
  return <section aria-label="Hindsight overview" className="flex flex-col gap-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3"><BrainCircuit className="size-7 text-primary" aria-hidden="true"/><div><h1 className="text-xl font-semibold">Hindsight</h1><p className="text-sm text-muted-foreground">Company memory and knowledge</p></div></div>
      <a className={buttonVariants({ variant: "outline" })} href="http://localhost:9999/" target="_blank" rel="noopener noreferrer">Open Hindsight <ExternalLink className="size-4"/></a>
    </header>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{metrics.map(({label,value,Icon}) => <Card key={label} className="py-4"><CardContent className="flex flex-col gap-2"><div className="flex items-center gap-2 text-sm text-muted-foreground"><Icon className="size-4" aria-hidden="true"/>{label}</div><div className="text-2xl font-semibold tabular-nums">{value === null ? "—" : value.toLocaleString()}</div></CardContent></Card>)}</div>
    <Card className="py-4"><CardContent className="flex flex-col gap-3"><div><h2 className="font-semibold">Knowledge distribution</h2><p className="text-xs text-muted-foreground">{passages === null ? "Documents by bank" : "Indexed passages by bank"}. Select a bank to browse its documents.</p></div>
      {knowledge.length === 0 ? <p className="text-sm text-muted-foreground">No knowledge banks yet.</p> : knowledge.map((space) => { const count = passages === null ? space.count : (space.passageCount ?? 0); return <button type="button" key={space.id} onClick={() => onSelect(space.id)} className="flex flex-col gap-1 rounded-md text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"><span className="flex justify-between gap-2 text-sm"><span>{space.name}</span><span className="tabular-nums">{count}</span></span><svg viewBox="0 0 100 4" preserveAspectRatio="none" className="h-2 w-full rounded-full bg-muted" aria-hidden="true"><rect width={count / max * 100} height="4" className="fill-primary"/></svg></button>; })}
    </CardContent></Card>
  </section>;
}
