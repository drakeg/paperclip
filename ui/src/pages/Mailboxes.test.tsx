import { describe, expect, it } from "vitest";
import type { MailboxItem } from "@paperclipai/shared";
import { mailboxRoute, mailboxTabs } from "./Mailboxes";

const item = (patch: Partial<MailboxItem>): MailboxItem => ({
  id: "i", kind: "ask_user_questions", status: "pending", title: null, excerpt: null, issueId: "t", issueIdentifier: "MAD-1",
  issueTitle: "Task", fromAgentId: null, fromUserId: null, toAgentId: null, toUserId: null, createdAt: "", resolvedAt: null, ...patch,
});

describe("Mailboxes", () => {
  it("offers tasks only for agents and no sent box for unaddressed requests", () => {
    expect(mailboxTabs("agent-1").map((tab) => tab.value)).toEqual(["inbox", "tasks", "sent", "history"]);
    expect(mailboxTabs("me").map((tab) => tab.value)).toEqual(["inbox", "sent", "history"]);
    expect(mailboxTabs("unaddressed").map((tab) => tab.value)).toEqual(["inbox", "history"]);
  });

  it("names both ends of a request and says when it was sent to no one", () => {
    const names = new Map([["bob", "Bob"], ["priya", "Priya"]]);
    expect(mailboxRoute(item({ fromAgentId: "bob", toAgentId: "priya" }), names)).toBe("Bob to Priya");
    expect(mailboxRoute(item({ fromAgentId: "bob" }), names)).toBe("Bob to anyone");
    expect(mailboxRoute(item({ fromAgentId: "gone", toUserId: "greg" }), names)).toBe("Former agent to You or a teammate");
  });
});
