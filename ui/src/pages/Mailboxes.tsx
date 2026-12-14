import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@/lib/router";
import { attentionApi } from "../api/attention";
import { agentsApi } from "../api/agents";
import { authApi } from "../api/auth";
import { useCompany } from "../context/CompanyContext";
import { queryKeys } from "../lib/queryKeys";
import type { AttentionItem } from "@paperclipai/shared";

export function mailboxItems(items: AttentionItem[], recipient: string, mine: boolean) {
  return items.filter(item => {
    if (!["approval", "decision", "issue_thread_interaction", "join_request", "review"].includes(item.sourceKind)) return false;
    const agent = item.resolverAudience?.addresseeAgentId;
    if (mine) return !agent && item.audience.kind === "user" && item.audience.userId === recipient;
    return agent === recipient;
  });
}

export function Mailboxes() {
  const { selectedCompanyId } = useCompany();
  const mine = useLocation().pathname.endsWith("/mailbox");
  const [recipient, setRecipient] = useState("");
  const session = useQuery({ queryKey: queryKeys.auth.session, queryFn: () => authApi.getSession() });
  const agents = useQuery({ queryKey: queryKeys.agents.list(selectedCompanyId!), queryFn: () => agentsApi.list(selectedCompanyId!), enabled: !!selectedCompanyId && !mine });
  const feed = useQuery({ queryKey: ["mailboxes", selectedCompanyId, mine], enabled: !!selectedCompanyId, queryFn: async () => {
    const items: AttentionItem[] = [];
    let cursor: string | undefined;
    do {
      const page = await attentionApi.list(selectedCompanyId!, { view: mine ? "mine" : "all", cursor });
      items.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return items;
  }});
  const userId = session.data?.user.id ?? session.data?.session.userId ?? "";
  const selected = mine ? userId : recipient;
  const items = selected ? mailboxItems(feed.data ?? [], selected, mine) : [];
  return <div className="space-y-4">
    <h1 className="text-xl font-semibold">{mine ? "My Mailbox" : "Mailboxes"}</h1>
    {!mine && <label className="flex items-center gap-2">Agent <select className="rounded-md border bg-background p-2" value={recipient} onChange={event => setRecipient(event.target.value)}><option value="">Select a mailbox</option>{agents.data?.map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label>}
    {(feed.isError || session.isError || (!mine && agents.isError)) ? <p role="alert">Unable to load mailbox. <button onClick={() => { void feed.refetch(); void session.refetch(); if (!mine) void agents.refetch(); }}>Retry</button></p> : feed.isLoading || session.isLoading || (!mine && agents.isLoading) ? <p>Loading mailbox…</p> : !selected ? <p>Select a recipient.</p> : <>
      <p className="text-sm text-muted-foreground">{items.length} open requests</p>
      {items.length === 0 && <p>No directed requests awaiting attention.</p>}
      {items.map(item => <div key={item.id} className="border-b py-3 space-y-1">
        <div className="font-medium">{item.subject.href ? <Link to={item.subject.href}>{item.subject.title ?? item.sourceKind}</Link> : item.subject.title ?? item.sourceKind}</div>
        <p className="text-sm">{item.whyNow}</p>
        <p className="text-sm text-muted-foreground">{item.originAgentName ?? "System"} · {item.sourceKind.replaceAll("_", " ")}</p>
      </div>)}
    </>}
  </div>;
}
