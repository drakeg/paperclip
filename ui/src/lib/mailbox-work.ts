import type { Issue, MailboxItem } from "@paperclipai/shared";

/** One entry of "My mailbox": a request, or a task that waits for the signed-in person. */
export interface MailboxWork {
  key: string;
  issueId: string;
  identifier: string | null;
  title: string;
  /** What the person is asked to do, in one or two sentences. */
  need: string | null;
  interactionId: string | null;
  approvalId: string | null;
}

export function requestWork(item: MailboxItem): MailboxWork {
  return { key: item.id, issueId: item.issueId, identifier: item.issueIdentifier, title: item.issueTitle,
    need: item.excerpt ?? item.title, interactionId: item.id, approvalId: null };
}

/**
 * Tasks assigned to the person, and stopped tasks whose next step belongs to
 * them or to the board. A task whose request is already listed is left out.
 */
export function taskWork(assigned: readonly Issue[], blocked: readonly Issue[], userId: string | null,
  requests: readonly MailboxItem[]): { work: MailboxWork; issue: Issue }[] {
  const listed = new Set(requests.map((item) => item.issueId));
  const waiting = blocked.filter(({ blockedInboxAttention: attention }) =>
    attention?.owner.type === "board" || (attention?.owner.type === "user" && attention.owner.userId === userId));
  const rows: { work: MailboxWork; issue: Issue }[] = [];
  // Stopped tasks come first: they say what is needed, and they hold up an agent.
  for (const issue of [...waiting, ...assigned]) {
    if (listed.has(issue.id)) continue;
    listed.add(issue.id);
    const attention = issue.blockedInboxAttention;
    const need = attention ? [attention.action.label, attention.action.detail].filter(Boolean).join(": ") : "";
    rows.push({ issue, work: { key: issue.id, issueId: issue.id, identifier: issue.identifier ?? null, title: issue.title,
      need: need || null, interactionId: attention?.interactionId ?? null, approvalId: attention?.approvalId ?? null } });
  }
  return rows;
}

export function isStoppedStatus(status: Issue["status"]): boolean {
  return status === "blocked" || status === "in_review" || status === "backlog";
}

/** The agent that works on the task, or the one that gave it to the person. */
export function sendBackTarget(issue: Pick<Issue, "assigneeAgentId" | "createdByAgentId">, agentIds: ReadonlySet<string>): string | null {
  return [issue.assigneeAgentId, issue.createdByAgentId].find((id): id is string => !!id && agentIds.has(id)) ?? null;
}
