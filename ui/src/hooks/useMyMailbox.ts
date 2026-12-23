import { useMemo } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { authApi } from "../api/auth";
import { issuesApi } from "../api/issues";
import { mailboxesApi } from "../api/mailboxes";
import { taskWork } from "../lib/mailbox-work";
import { queryKeys } from "../lib/queryKeys";

export const TASK_STATUSES = "todo,in_progress,in_review,blocked";

/** Everything that waits for the signed-in person. The page and the sidebar count share these reads. */
export function useMyMailbox(companyId: string | null | undefined, enabled = true) {
  const canRead = enabled && !!companyId;
  const session = useQuery({ queryKey: queryKeys.auth.session, queryFn: () => authApi.getSession() });
  const userId = session.data?.user?.id ?? session.data?.session?.userId ?? null;
  const requests = useInfiniteQuery({
    queryKey: ["mailboxes", companyId, "me", "inbox"],
    queryFn: ({ pageParam }) => mailboxesApi.list(companyId!, "me", "inbox", pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => last.hasMore ? pages.reduce((total, page) => total + page.items.length, 0) : undefined,
    enabled: canRead, staleTime: 30_000, refetchInterval: 60_000,
  });
  const tasks = useQuery({
    queryKey: ["mailboxes", companyId, "me", "tasks"],
    queryFn: async () => {
      const [assigned, blocked] = await Promise.all([
        issuesApi.list(companyId!, { assigneeUserId: "me", status: TASK_STATUSES }),
        issuesApi.list(companyId!, { attention: "blocked", includeBlockedInboxAttention: true, includeRoutineExecutions: true,
          includeAgentCreatedTasks: true, includeParticipatedTasks: true, limit: 200 }),
      ]);
      return { assigned, blocked };
    },
    enabled: canRead, staleTime: 30_000, refetchInterval: 60_000,
  });
  const items = useMemo(() => requests.data?.pages.flatMap((page) => page.items) ?? [], [requests.data]);
  const taskRows = useMemo(() => tasks.data ? taskWork(tasks.data.assigned, tasks.data.blocked, userId, items) : [], [tasks.data, userId, items]);
  return { userId, requests, tasks, items, taskRows, count: items.length + taskRows.length };
}
