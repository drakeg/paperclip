import { useEffect, useMemo } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { UNADDRESSED_MAILBOX, type Agent, type MailboxBox, type MailboxItem } from "@paperclipai/shared";
import { Link, useNavigate, useParams, useSearchParams } from "@/lib/router";
import { agentsApi } from "../api/agents";
import { authApi } from "../api/auth";
import { issuesApi } from "../api/issues";
import { mailboxesApi } from "../api/mailboxes";
import { MailboxWorkItem } from "../components/MailboxWorkItem";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "../components/ui/tabs";
import { useBreadcrumbs } from "../context/BreadcrumbContext";
import { useCompany } from "../context/CompanyContext";
import { requestWork, taskWork } from "../lib/mailbox-work";
import { queryKeys } from "../lib/queryKeys";
import { timeAgo } from "../lib/timeAgo";
import { agentRouteRef, cn } from "../lib/utils";

const TASK_STATUSES = "todo,in_progress,in_review,blocked";
type MailboxTab = MailboxBox | "tasks";

const KIND_LABELS: Record<string, string> = {
  ask_user_questions: "Question",
  request_confirmation: "Approval",
  request_checkbox_confirmation: "Approval",
  request_item_verdicts: "Review",
  suggest_tasks: "Suggested tasks",
};

const EMPTY_TEXT: Record<MailboxTab, string> = {
  inbox: "Nothing is waiting for an answer.",
  tasks: "No open tasks.",
  sent: "Nothing sent yet.",
  history: "No answered requests yet.",
};

export function mailboxTabs(owner: string): { value: MailboxTab; label: string }[] {
  const tabs: { value: MailboxTab; label: string }[] = [{ value: "inbox", label: "Waiting" }];
  if (owner !== "me" && owner !== UNADDRESSED_MAILBOX) tabs.push({ value: "tasks", label: "Tasks" });
  if (owner !== UNADDRESSED_MAILBOX) tabs.push({ value: "sent", label: "Sent" });
  tabs.push({ value: "history", label: "Answered" });
  return tabs;
}

/** "Bob to Priya"; a request that names no one reads "Bob to anyone". */
export function mailboxRoute(item: MailboxItem, names: ReadonlyMap<string, string>): string {
  const person = (agentId: string | null, userId: string | null, fallback: string) =>
    agentId ? names.get(agentId) ?? "Former agent" : userId ? "You or a teammate" : fallback;
  return `${person(item.fromAgentId, item.fromUserId, "System")} to ${person(item.toAgentId, item.toUserId, "anyone")}`;
}

function MailboxLink({ to, label, count, detail, active }: {
  to: string; label: string; count: number; detail?: string; active: boolean;
}) {
  return (
    <Link to={to} aria-current={active ? "page" : undefined}
      className={cn("flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-accent", active && "bg-accent font-medium")}>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {detail && <span className="shrink-0 text-xs text-muted-foreground">{detail}</span>}
      {count > 0 && <Badge aria-label={`${count} waiting`}>{count}</Badge>}
    </Link>
  );
}

export function Mailboxes() {
  const { selectedCompanyId: companyId } = useCompany();
  const { owner = "me" } = useParams<{ owner?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { setBreadcrumbs } = useBreadcrumbs();
  useEffect(() => { setBreadcrumbs([{ label: "Mailboxes" }]); }, [setBreadcrumbs]);

  const tabs = mailboxTabs(owner);
  const tab = tabs.find(({ value }) => value === searchParams.get("tab"))?.value ?? "inbox";

  const agents = useQuery({
    queryKey: queryKeys.agents.list(companyId!), queryFn: () => agentsApi.list(companyId!), enabled: !!companyId,
  });
  const summary = useQuery({
    queryKey: ["mailboxes", companyId, "summary"], queryFn: () => mailboxesApi.summary(companyId!), enabled: !!companyId,
  });
  const requests = useInfiniteQuery({
    queryKey: ["mailboxes", companyId, owner, tab],
    queryFn: ({ pageParam }) => mailboxesApi.list(companyId!, owner, tab as MailboxBox, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => last.hasMore ? pages.reduce((total, page) => total + page.items.length, 0) : undefined,
    enabled: !!companyId && tab !== "tasks",
  });
  const tasks = useQuery({
    queryKey: ["mailboxes", companyId, owner, "tasks"],
    queryFn: () => issuesApi.list(companyId!, { assigneeAgentId: owner, status: TASK_STATUSES }),
    enabled: !!companyId && tab === "tasks",
  });

  const mine = owner === "me";
  const session = useQuery({ queryKey: queryKeys.auth.session, queryFn: () => authApi.getSession() });
  const userId = session.data?.user?.id ?? session.data?.session?.userId ?? null;
  const myTasks = useQuery({
    queryKey: ["mailboxes", companyId, "me", "tasks"],
    queryFn: async () => {
      const [assigned, blocked] = await Promise.all([
        issuesApi.list(companyId!, { assigneeUserId: "me", status: TASK_STATUSES }),
        issuesApi.list(companyId!, { attention: "blocked", includeBlockedInboxAttention: true, includeRoutineExecutions: true,
          includeAgentCreatedTasks: true, includeParticipatedTasks: true, limit: 200 }),
      ]);
      return { assigned, blocked };
    },
    enabled: !!companyId && mine,
  });

  const agentById = useMemo(() => new Map((agents.data ?? []).map((agent): [string, Agent] => [agent.id, agent])), [agents.data]);
  const names = useMemo(() => new Map([...agentById].map(([id, agent]) => [id, agent.name])), [agentById]);
  const selectedAgent = agentById.get(owner);
  const heading = owner === "me" ? "My mailbox" : owner === UNADDRESSED_MAILBOX ? "Sent to no one" : selectedAgent?.name ?? "Mailbox";
  const active = tab === "tasks" ? tasks : requests;
  const items = requests.data?.pages.flatMap((page) => page.items) ?? [];
  const waiting = mine && tab === "inbox";
  const taskRows = waiting && myTasks.data ? taskWork(myTasks.data.assigned, myTasks.data.blocked, userId, items) : [];
  const activeAgents = (agents.data ?? []).filter((agent) => agent.status !== "terminated");
  const empty = waiting ? items.length === 0 && myTasks.isSuccess && taskRows.length === 0 : tab === "tasks" ? tasks.data?.length === 0 : items.length === 0;

  return (
    <div className="flex flex-col gap-6 md:flex-row">
      <nav aria-label="Mailboxes" className="space-y-1 md:w-60 md:shrink-0">
        <MailboxLink to="/mailboxes" label="My mailbox" count={summary.data?.me.requests ?? 0} active={owner === "me"} />
        <MailboxLink to={`/mailboxes/${UNADDRESSED_MAILBOX}`} label="Sent to no one"
          count={summary.data?.unaddressed.requests ?? 0} active={owner === UNADDRESSED_MAILBOX} />
        <div className="px-3 pt-4 pb-1 text-xs text-muted-foreground">Agents</div>
        {summary.data?.agents.map((entry) => (
          <MailboxLink key={entry.agentId} to={`/mailboxes/${entry.agentId}`} label={names.get(entry.agentId) ?? "Agent"}
            count={entry.requests} detail={entry.tasks > 0 ? `${entry.tasks} tasks` : undefined} active={owner === entry.agentId} />
        ))}
        {summary.isError && <p role="alert" className="px-3 text-sm">Couldn't load mailboxes. <button className="underline" onClick={() => void summary.refetch()}>Retry</button></p>}
      </nav>
      <section aria-label={heading} className="min-w-0 flex-1 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">{heading}</h1>
          {selectedAgent && <Button asChild size="sm" variant="outline">
            <Link to={`/chats/${encodeURIComponent(agentRouteRef(selectedAgent))}`}>Message {selectedAgent.name}</Link>
          </Button>}
        </div>
        {owner === UNADDRESSED_MAILBOX && <p className="text-sm text-muted-foreground">
          These requests name no recipient. They also show in your own mailbox, where you can answer them.
        </p>}
        <Tabs value={tab} onValueChange={(next) => navigate(`/mailboxes/${owner}?tab=${next}`, { replace: true })}>
          <TabsList variant="line">
            {tabs.map(({ value, label }) => <TabsTrigger key={value} value={value}>{label}</TabsTrigger>)}
          </TabsList>
        </Tabs>
        {active.isError ? <p role="alert" className="text-sm">Couldn't load this mailbox. <button className="underline" onClick={() => void active.refetch()}>Retry</button></p>
          : active.isPending ? <p className="text-sm text-muted-foreground">Loading…</p>
          : empty ? <p className="text-sm text-muted-foreground">{EMPTY_TEXT[tab]}</p>
          : tab === "tasks" ? <ul className="divide-y divide-border">
            {tasks.data?.map((task) => <li key={task.id} className="py-3">
              <Link to={`/issues/${task.identifier ?? task.id}`} className="text-sm font-medium hover:underline">{task.identifier} {task.title}</Link>
              <p className="text-xs text-muted-foreground">{task.status.replaceAll("_", " ")} · updated {timeAgo(task.updatedAt)}</p>
            </li>)}
          </ul>
          : <ul className="divide-y divide-border">
            {waiting && companyId ? <>
              {items.map((item) => <MailboxWorkItem key={item.id} companyId={companyId} work={requestWork(item)}
                meta={`${KIND_LABELS[item.kind] ?? "Request"} · ${mailboxRoute(item, names)} · ${timeAgo(item.createdAt)}`}
                agents={activeAgents} agentMap={agentById} currentUserId={userId} />)}
              {taskRows.map(({ work, issue }) => <MailboxWorkItem key={work.key} companyId={companyId} work={work}
                meta={`${issue.assigneeUserId ? "Assigned to you" : "Waiting for you"} · ${issue.status.replaceAll("_", " ")} · updated ${timeAgo(issue.updatedAt)}`}
                agents={activeAgents} agentMap={agentById} currentUserId={userId} />)}
            </> : items.map((item) => <li key={item.id} className="space-y-1 py-3">
              <Link to={`/issues/${item.issueIdentifier ?? item.issueId}#interaction-${item.id}`} className="text-sm font-medium hover:underline">
                {item.issueIdentifier} {item.issueTitle}
              </Link>
              {(item.excerpt ?? item.title) && <p className="text-sm">{item.excerpt ?? item.title}</p>}
              <p className="text-xs text-muted-foreground">
                {KIND_LABELS[item.kind] ?? "Request"} · {mailboxRoute(item, names)} · {timeAgo(item.createdAt)}
                {item.status !== "pending" && ` · ${item.status.replaceAll("_", " ")}`}
              </p>
            </li>)}
          </ul>}
        {waiting && myTasks.isError && <p role="alert" className="text-sm">Couldn't load your tasks. <button className="underline" onClick={() => void myTasks.refetch()}>Retry</button></p>}
        {tab !== "tasks" && requests.hasNextPage && <Button variant="outline" size="sm" disabled={requests.isFetchingNextPage} onClick={() => void requests.fetchNextPage()}>Show more</Button>}
      </section>
    </div>
  );
}
