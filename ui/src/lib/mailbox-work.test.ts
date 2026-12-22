import { describe, expect, it } from "vitest";
import type { Issue, MailboxItem } from "@paperclipai/shared";
import { sendBackTarget, taskWork } from "./mailbox-work";

const issue = (id: string, owner?: { type: string; userId?: string }) => ({ id, identifier: id, title: id, status: "blocked",
  ...(owner ? { blockedInboxAttention: { owner: { userId: null, ...owner }, action: { label: "Approve", detail: "the budget" },
    interactionId: null, approvalId: null } } : {}) }) as unknown as Issue;

describe("mailbox work", () => {
  it("lists stopped tasks that wait for the person or the board, then assigned tasks, once each", () => {
    const blocked = [issue("board", { type: "board" }), issue("mine", { type: "user", userId: "greg" }),
      issue("ann", { type: "user", userId: "ann" }), issue("agent", { type: "agent" }), issue("asked", { type: "board" })];
    const rows = taskWork([issue("mine"), issue("assigned")], blocked, "greg", [{ issueId: "asked" } as MailboxItem]);
    expect(rows.map(({ work }) => [work.key, work.need])).toEqual([
      ["board", "Approve: the budget"], ["mine", "Approve: the budget"], ["assigned", null]]);
  });

  it("sends back to the working agent, else to the agent that created the task", () => {
    const agents = new Set(["bob", "priya"]);
    expect(sendBackTarget({ assigneeAgentId: "bob", createdByAgentId: "priya" }, agents)).toBe("bob");
    expect(sendBackTarget({ assigneeAgentId: null, createdByAgentId: "priya" }, agents)).toBe("priya");
    expect(sendBackTarget({ assigneeAgentId: null, createdByAgentId: "gone" }, agents)).toBeNull();
  });
});
