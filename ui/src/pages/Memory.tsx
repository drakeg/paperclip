import { MemoryOverview } from "./MemoryOverview";
import { useEffect, useState, type FormEvent } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CompanyMemoryItem, CompanyMemorySpace, CompanyMemorySpaceKind } from "@paperclipai/shared";
import { useSearchParams } from "@/lib/router";
import { companyMemoryApi } from "../api/company-memory";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { useBreadcrumbs } from "../context/BreadcrumbContext";
import { useCompany } from "../context/CompanyContext";
import { timeAgo } from "../lib/timeAgo";
import { cn } from "../lib/utils";

const GROUPS: { kind: CompanyMemorySpaceKind; label: string }[] = [
  { kind: "company", label: "Company" },
  { kind: "agent", label: "Agents" },
  { kind: "project", label: "Projects" },
  { kind: "knowledge", label: "Documents" },
];

export function groupSpaces(spaces: readonly CompanyMemorySpace[]) {
  return GROUPS.map((group) => ({ ...group, spaces: spaces.filter((space) => space.kind === group.kind) }))
    .filter((group) => group.spaces.length > 0);
}

export function spaceDescription(space: CompanyMemorySpace): string {
  switch (space.kind) {
    case "company": return "Rules and facts every agent can use.";
    case "agent": return `Lessons only ${space.name} uses.`;
    case "project": return "Lessons for everyone working on this project.";
    case "knowledge": return "Documents copied from your repositories. Agents can search inside them. Edit them in the repository.";
  }
}

function MemoryRow({ item, showSpace, onForget, busy }: {
  item: CompanyMemoryItem; showSpace: boolean; onForget?: () => void; busy: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const details = [showSpace ? item.spaceName : null, item.savedAt ? `saved ${timeAgo(item.savedAt)}` : null].filter(Boolean).join(" · ");
  return (
    <li className="flex items-start gap-3 py-3">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm whitespace-pre-wrap break-words">{item.text}</p>
        {details && <p className="text-xs text-muted-foreground">{details}</p>}
      </div>
      {onForget && (confirming ? <span className="flex shrink-0 gap-1">
        <Button size="sm" variant="destructive" disabled={busy} onClick={onForget}>Forget</Button>
        <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>Keep</Button>
      </span> : <Button size="sm" variant="ghost" className="shrink-0" onClick={() => setConfirming(true)}>Forget</Button>)}
    </li>
  );
}

export function Memory() {
  const { selectedCompanyId: companyId } = useCompany();
  const { setBreadcrumbs } = useBreadcrumbs();
  useEffect(() => { setBreadcrumbs([{ label: "Memory" }]); }, [setBreadcrumbs]);
  const [params, setParams] = useSearchParams();
  const spaceId = params.get("space") ?? "company";
  const query = params.get("q") ?? "";
  const [draftQuery, setDraftQuery] = useState(query);
  useEffect(() => { setDraftQuery(query); }, [query]);
  const [text, setText] = useState("");
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: ["company-memory", companyId] });

  const overview = useQuery({ queryKey: ["company-memory", companyId, "overview"], queryFn: () => companyMemoryApi.overview(companyId!), enabled: !!companyId });
  const ready = !!companyId && overview.data?.available === true;
  const spaces = overview.data?.spaces ?? [];
  const space = spaces.find(({ id }) => id === spaceId) ?? spaces[0];
  const list = useInfiniteQuery({
    queryKey: ["company-memory", companyId, "list", space?.id],
    queryFn: ({ pageParam }) => companyMemoryApi.list(companyId!, space!.id, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((total, page) => total + page.items.length, 0);
      return last.items.length > 0 && loaded < last.total ? loaded : undefined;
    },
    enabled: ready && !!space && !query,
  });
  const search = useQuery({ queryKey: ["company-memory", companyId, "search", query], queryFn: () => companyMemoryApi.search(companyId!, query), enabled: ready && !!query });
  const save = useMutation({
    mutationFn: () => companyMemoryApi.save(companyId!, space!.id, text.trim()),
    onSuccess: () => { setText(""); void refresh(); },
  });
  const forget = useMutation({ mutationFn: (item: CompanyMemoryItem) => companyMemoryApi.forget(companyId!, item.spaceId, item.id), onSuccess: refresh });

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const next = draftQuery.trim();
    setParams(next ? { q: next } : { space: spaceId });
  };

  if (overview.isPending) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (overview.isError || !overview.data.available) return (
    <div className="space-y-2">
      <h1 className="text-xl font-semibold">Memory</h1>
      {overview.data && !overview.data.configured
        ? <p className="text-sm text-muted-foreground">Memory isn't set up. Set PAPERCLIP_MEMORY_URL to the address of your Hindsight service, then restart Paperclip.</p>
        : <p role="alert" className="text-sm">The memory service isn't answering. Agents keep working without it. <button className="underline" onClick={() => void overview.refetch()}>Try again</button></p>}
    </div>
  );

  const active = query ? search : list;
  const items = query ? search.data?.items ?? [] : list.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <div className="flex flex-col gap-6">
      <MemoryOverview spaces={spaces} onSelect={(id) => { save.reset(); setParams({ space: id }); }} />
      <div className="flex flex-col gap-6 md:flex-row">
      <nav aria-label="Memory spaces" className="space-y-1 md:w-60 md:shrink-0">
        {groupSpaces(spaces).map((group) => <div key={group.kind}>
          <div className="px-3 pt-3 pb-1 text-xs text-muted-foreground">{group.label}</div>
          {group.spaces.map((entry) => {
            const current = !query && entry.id === space?.id;
            return <button key={entry.id} type="button" aria-current={current ? "page" : undefined}
              onClick={() => { save.reset(); setParams({ space: entry.id }); }}
              className={cn("flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm hover:bg-accent", current && "bg-accent font-medium")}>
              <span className="min-w-0 flex-1 truncate">{entry.name}</span>
              {entry.count > 0 && <span className="shrink-0 text-xs text-muted-foreground">{entry.count}</span>}
            </button>;
          })}
        </div>)}
      </nav>
      <section aria-label="Memories" className="min-w-0 flex-1 space-y-4">
        <form onSubmit={submitSearch} role="search" className="flex gap-2">
          <Input value={draftQuery} onChange={(event) => setDraftQuery(event.target.value)} placeholder="Search everything the team remembers" aria-label="Search memory" />
          <Button type="submit" variant="outline">Search</Button>
        </form>
        {query ? <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">Results for “{query}”</h1>
          <Button size="sm" variant="ghost" onClick={() => setParams({ space: spaceId })}>Clear</Button>
        </div> : space && <div>
          <h1 className="text-xl font-semibold">{space.name}</h1>
          <p className="text-sm text-muted-foreground">{spaceDescription(space)}</p>
        </div>}
        {!query && space && space.kind !== "knowledge" && <form className="space-y-2"
          onSubmit={(event) => { event.preventDefault(); if (text.trim()) save.mutate(); }}>
          <Textarea value={text} maxLength={3000} rows={2} aria-label="New memory"
            onChange={(event) => { setText(event.target.value); if (!save.isIdle) save.reset(); }}
            placeholder="Add something worth remembering. Leave out passwords and keys." />
          <div className="flex items-center gap-3">
            <Button type="submit" size="sm" disabled={text.trim().length < 3 || save.isPending}>Remember this</Button>
            {save.isSuccess && <p role="status" className="text-xs text-muted-foreground">Saved. It shows here after a minute or two. <button type="button" className="underline" onClick={() => void refresh()}>Refresh</button></p>}
            {save.isError && <p role="alert" className="text-xs text-destructive">{save.error.message}</p>}
          </div>
        </form>}
        {forget.isError && <p role="alert" className="text-sm text-destructive">Couldn't forget that. {forget.error.message}</p>}
        {active.isError ? <p role="alert" className="text-sm">Couldn't load memories. <button className="underline" onClick={() => void active.refetch()}>Retry</button></p>
          : active.isPending ? <p className="text-sm text-muted-foreground">Loading…</p>
          : items.length === 0 ? <p className="text-sm text-muted-foreground">{query ? "Nothing found." : "Nothing saved here yet."}</p>
          : <ul className="divide-y divide-border">
            {items.map((item) => <MemoryRow key={`${item.spaceId}:${item.id}`} item={item} showSpace={!!query} busy={forget.isPending}
              onForget={item.kind === "memory" ? () => forget.mutate(item) : undefined} />)}
          </ul>}
        {!query && list.hasNextPage && <Button variant="outline" size="sm" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>Show more</Button>}
      </section>
      </div>
    </div>
  );
}
