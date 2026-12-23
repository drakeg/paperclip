import { and, count, desc, eq, inArray, isNull, ne, notInArray, or, type SQL } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import { agents, issues, issueThreadInteractions } from "@paperclipai/db";
import { UNADDRESSED_MAILBOX, type MailboxBox, type MailboxItem, type MailboxPage, type MailboxSummary } from "@paperclipai/shared";
import { issueReadSqlCondition, type AuthorizationActor } from "./authorization.js";
import { visibleIssueCondition } from "./issue-visibility.js";

const EXCERPT_LENGTH = 280;
const MAX_PAGE = 100;

export type MailboxOwner =
  | { kind: "agent"; agentId: string }
  | { kind: "user"; userId: string }
  | { kind: typeof UNADDRESSED_MAILBOX };

/** Reads only question and prompt text; tool arguments and proposed secrets stay on the task. */
function requestExcerpt(kind: string, payload: unknown): string | null {
  const data = (payload ?? {}) as { questions?: { prompt?: unknown }[]; prompt?: unknown };
  const text = kind === "ask_user_questions"
    ? (Array.isArray(data.questions) ? data.questions : []).map((question) => question?.prompt)
        .filter((prompt): prompt is string => typeof prompt === "string").join(" ")
    : kind === "request_confirmation" && typeof data.prompt === "string" ? data.prompt : "";
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return null;
  return flat.length > EXCERPT_LENGTH ? `${flat.slice(0, EXCERPT_LENGTH - 1)}…` : flat;
}

const interactions = issueThreadInteractions;
const unaddressed = () => and(isNull(interactions.addresseeAgentId), isNull(interactions.addresseeUserId))!;
const openTask = () => notInArray(issues.status, ["done", "cancelled"]);

function addressedTo(owner: MailboxOwner): SQL {
  if (owner.kind === "agent") return eq(interactions.addresseeAgentId, owner.agentId);
  if (owner.kind === "user") return eq(interactions.addresseeUserId, owner.userId);
  return unaddressed();
}

function boxCondition(owner: MailboxOwner, box: MailboxBox): SQL | null {
  // Anyone may answer a request that names no one, so each person also sees it in their own inbox.
  if (box === "inbox") return and(eq(interactions.status, "pending"), openTask(),
    owner.kind === "user" ? or(addressedTo(owner), unaddressed()) : addressedTo(owner))!;
  if (box === "sent") {
    if (owner.kind === "agent") return eq(interactions.createdByAgentId, owner.agentId);
    if (owner.kind === "user") return eq(interactions.createdByUserId, owner.userId);
    return null;
  }
  const resolvedBy = owner.kind === "agent" ? eq(interactions.resolvedByAgentId, owner.agentId)
    : owner.kind === "user" ? eq(interactions.resolvedByUserId, owner.userId) : undefined;
  return and(ne(interactions.status, "pending"), or(addressedTo(owner), resolvedBy))!;
}

export function mailboxService(db: Db) {
  /** Every read goes through the same task privacy rule as the task list. */
  async function readable(companyId: string, actor: AuthorizationActor) {
    return and(
      eq(issues.companyId, companyId),
      visibleIssueCondition(),
      await issueReadSqlCondition(db, actor),
    )!;
  }

  return {
    async summary(companyId: string, userId: string, actor: AuthorizationActor): Promise<MailboxSummary> {
      const canRead = await readable(companyId, actor);
      const pending = and(eq(interactions.companyId, companyId), eq(interactions.status, "pending"), openTask(), canRead)!;
      const [roster, requestRows, mine, open, taskRows] = await Promise.all([
        db.select({ id: agents.id }).from(agents)
          .where(and(eq(agents.companyId, companyId), ne(agents.status, "terminated"))).orderBy(agents.name),
        db.select({ agentId: interactions.addresseeAgentId, total: count() }).from(interactions)
          .innerJoin(issues, eq(issues.id, interactions.issueId)).where(pending).groupBy(interactions.addresseeAgentId),
        db.select({ total: count() }).from(interactions).innerJoin(issues, eq(issues.id, interactions.issueId))
          .where(and(pending, eq(interactions.addresseeUserId, userId))),
        db.select({ total: count() }).from(interactions).innerJoin(issues, eq(issues.id, interactions.issueId))
          .where(and(pending, unaddressed())),
        db.select({ agentId: issues.assigneeAgentId, total: count() }).from(issues)
          .where(and(canRead, inArray(issues.status, ["todo", "in_progress", "in_review", "blocked"])))
          .groupBy(issues.assigneeAgentId),
      ]);
      const requests = new Map(requestRows.map((row) => [row.agentId, row.total]));
      const tasks = new Map(taskRows.map((row) => [row.agentId, row.total]));
      return {
        me: { requests: (mine[0]?.total ?? 0) + (open[0]?.total ?? 0) },
        unaddressed: { requests: open[0]?.total ?? 0 },
        agents: roster.map(({ id }) => ({ agentId: id, requests: requests.get(id) ?? 0, tasks: tasks.get(id) ?? 0 })),
      };
    },

    async list(companyId: string, owner: MailboxOwner, actor: AuthorizationActor, options: {
      box: MailboxBox; limit?: number; offset?: number;
    }): Promise<MailboxPage> {
      const box = boxCondition(owner, options.box);
      if (!box) return { items: [], hasMore: false };
      const limit = Math.min(Math.max(options.limit ?? 50, 1), MAX_PAGE);
      const rows = await db.select({ interaction: interactions, identifier: issues.identifier, issueTitle: issues.title })
        .from(interactions).innerJoin(issues, eq(issues.id, interactions.issueId))
        .where(and(eq(interactions.companyId, companyId), await readable(companyId, actor), box))
        .orderBy(desc(interactions.createdAt), desc(interactions.id))
        .limit(limit + 1).offset(Math.max(options.offset ?? 0, 0));
      const items = rows.slice(0, limit).map(({ interaction: row, identifier, issueTitle }): MailboxItem => ({
        id: row.id,
        kind: row.kind,
        status: row.status,
        title: row.title,
        excerpt: requestExcerpt(row.kind, row.payload),
        issueId: row.issueId,
        issueIdentifier: identifier,
        issueTitle,
        fromAgentId: row.createdByAgentId,
        fromUserId: row.createdByUserId,
        toAgentId: row.addresseeAgentId,
        toUserId: row.addresseeUserId,
        createdAt: row.createdAt.toISOString(),
        resolvedAt: row.resolvedAt?.toISOString() ?? null,
      }));
      return { items, hasMore: rows.length > limit };
    },
  };
}
