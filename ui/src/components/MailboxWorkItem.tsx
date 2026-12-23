import { useId, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { Agent, Issue } from "@paperclipai/shared";
import { Link } from "@/lib/router";
import { attentionApi } from "../api/attention";
import { describeError } from "../api/errors";
import { issuesApi } from "../api/issues";
import { isStoppedStatus, sendBackTarget, type MailboxWork } from "../lib/mailbox-work";
import { queryKeys } from "../lib/queryKeys";
import { timeAgo } from "../lib/timeAgo";
import { AttentionInteractionResolver } from "./AttentionInteractionResolver";
import { InlineEntitySelector } from "./InlineEntitySelector";
import { MarkdownBody } from "./MarkdownBody";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";

type Action = "ask" | "send_back" | "reassign";

const DONE_TEXT: Record<Action, string> = {
  ask: "Question sent. This stays here until you decide.",
  send_back: "Sent back.",
  reassign: "Reassigned.",
};

function TaskContext({ issue }: { issue: Issue }) {
  const comments = useQuery({
    queryKey: ["mailboxes", "latest-comment", issue.id],
    queryFn: () => issuesApi.listComments(issue.id, { order: "desc", limit: 1 }),
  });
  const latest = comments.data?.[0];
  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-xs text-muted-foreground">Task description</h3>
        {issue.description?.trim() ? <MarkdownBody className="text-sm">{issue.description}</MarkdownBody>
          : <p className="text-sm text-muted-foreground">This task has no description.</p>}
      </div>
      {latest && <div>
        <h3 className="text-xs text-muted-foreground">Latest comment · {timeAgo(latest.createdAt)}</h3>
        <MarkdownBody className="text-sm">{latest.body}</MarkdownBody>
      </div>}
    </div>
  );
}

function TaskActions({ companyId, issue, interactionId, agents, onDone }: {
  companyId: string; issue: Issue; interactionId: string | null; agents: Agent[]; onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const noteId = useId();
  const [note, setNote] = useState("");
  const [assignee, setAssignee] = useState("");
  const names = useMemo(() => new Map(agents.map((agent) => [agent.id, agent.name])), [agents]);
  const backTo = sendBackTarget(issue, new Set(names.keys()));
  const text = note.trim();

  const act = useMutation({
    mutationFn: async (action: Action) => {
      if (action === "ask") {
        await issuesApi.addComment(issue.id, text);
        return action;
      }
      const nextAssignee = action === "reassign" ? assignee : backTo;
      await issuesApi.update(issue.id, {
        ...(nextAssignee !== issue.assigneeAgentId || issue.assigneeUserId
          ? { assigneeAgentId: nextAssignee, assigneeUserId: null } : {}),
        // A stopped task must be open again, or its new owner is never started.
        ...(isStoppedStatus(issue.status) ? { status: "todo" } : {}),
        ...(text ? { comment: text } : {}),
      });
      // The task moved on, so nobody should still be asked to answer the old request.
      // The task change can already have closed it.
      if (interactionId) {
        await attentionApi.close(companyId, "issue_thread_interaction", interactionId, { mode: "withdraw", reason: text || null })
          .catch(async (error) => {
            const current = (await issuesApi.listInteractions(issue.id)).find((entry) => entry.id === interactionId);
            if (current?.status === "pending") throw error;
          });
      }
      return action;
    },
    onSuccess: (action) => {
      setNote("");
      if (action !== "ask") onDone();
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["mailboxes"] });
      void queryClient.invalidateQueries({ queryKey: ["issues"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.attention(companyId) });
    },
  });

  const busy = act.isPending;
  return (
    <div className="space-y-3">
      <label htmlFor={noteId} className="text-sm font-medium">Your message</label>
      <Textarea id={noteId} value={note} disabled={busy} onChange={(event) => setNote(event.target.value)}
        placeholder="Ask a question, or say what needs to change" />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={busy || !text} onClick={() => act.mutate("ask")}>Ask a question</Button>
        {backTo && <Button size="sm" variant="outline" disabled={busy || !text} onClick={() => act.mutate("send_back")}>
          Send back to {names.get(backTo)}
        </Button>}
        <InlineEntitySelector value={assignee} disabled={busy} onChange={setAssignee} hideNone
          options={agents.filter((agent) => agent.id !== issue.assigneeAgentId).map((agent) => ({ id: agent.id, label: agent.name }))}
          placeholder="Choose an agent" noneLabel="No agent" searchPlaceholder="Search agents" emptyMessage="No agents found." />
        <Button size="sm" variant="outline" disabled={busy || !assignee} onClick={() => act.mutate("reassign")}>Reassign task</Button>
      </div>
      {act.isError && <p role="alert" className="text-sm">{describeError(act.error).body}</p>}
      {act.isSuccess && <p role="status" className="text-sm text-muted-foreground">{DONE_TEXT[act.data]}</p>}
    </div>
  );
}

/** One thing that waits for the signed-in person, with everything needed to decide it in place. */
export function MailboxWorkItem({ companyId, work, meta, agents, agentMap, currentUserId }: {
  companyId: string; work: MailboxWork; meta: string; agents: Agent[]; agentMap: Map<string, Agent>; currentUserId: string | null;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const queryClient = useQueryClient();
  const issue = useQuery({
    queryKey: ["mailboxes", "task", work.issueId], queryFn: () => issuesApi.get(work.issueId), enabled: open,
  });
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <li className="py-3">
      <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}
        className="flex w-full items-start gap-2 text-left">
        <Chevron className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1 space-y-1">
          <span className="block text-sm font-medium">{work.identifier} {work.title}</span>
          {work.need && <span className="block text-sm">{work.need}</span>}
          <span className="block text-xs text-muted-foreground">{meta}</span>
        </span>
      </button>
      {open && <div id={panelId} className="space-y-4 pt-3 pl-6">
        {work.interactionId && <AttentionInteractionResolver companyId={companyId} issueId={work.issueId}
          interactionId={work.interactionId} agentMap={agentMap} currentUserId={currentUserId}
          onResolved={() => void queryClient.invalidateQueries({ queryKey: ["mailboxes"] })} />}
        {work.approvalId && <Button asChild size="sm"><Link to={`/approvals/${work.approvalId}`}>Review approval</Link></Button>}
        {issue.isError ? <p role="alert" className="text-sm">Couldn't load this task. <button className="underline" onClick={() => void issue.refetch()}>Retry</button></p>
          : issue.isPending ? <p className="text-sm text-muted-foreground">Loading…</p>
          : <>
            <TaskContext issue={issue.data} />
            <TaskActions companyId={companyId} issue={issue.data} interactionId={work.interactionId} agents={agents}
              onDone={() => setOpen(false)} />
          </>}
        <Link to={`/issues/${work.identifier ?? work.issueId}`} className="text-sm underline">Open full task</Link>
      </div>}
    </li>
  );
}
