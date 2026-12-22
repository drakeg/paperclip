// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Agent, Issue } from "@paperclipai/shared";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const api = vi.hoisted(() => ({
  get: vi.fn(), listComments: vi.fn(), addComment: vi.fn(), update: vi.fn(), listInteractions: vi.fn(), close: vi.fn(),
}));
vi.mock("../api/issues", () => ({ issuesApi: api }));
vi.mock("../api/attention", () => ({ attentionApi: { close: api.close } }));
vi.mock("@/lib/router", () => ({ Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a> }));
vi.mock("./AttentionInteractionResolver", () => ({
  AttentionInteractionResolver: ({ interactionId }: { interactionId: string }) => <div data-testid="decision">{interactionId}</div>,
}));
vi.mock("./MarkdownBody", () => ({ MarkdownBody: ({ children }: { children: string }) => <div>{children}</div> }));
vi.mock("./InlineEntitySelector", () => ({
  InlineEntitySelector: ({ options, onChange }: { options: { id: string; label: string }[]; onChange: (id: string) => void }) =>
    <>{options.map((option) => <button key={option.id} onClick={() => onChange(option.id)}>Pick {option.label}</button>)}</>,
}));

import { MailboxWorkItem } from "./MailboxWorkItem";

const agents = [{ id: "bob", name: "Bob" }, { id: "priya", name: "Priya" }] as Agent[];
const issue = { id: "t1", identifier: "MAD-1", title: "Pick a logo", description: "Choose one of three logos.",
  status: "blocked", assigneeAgentId: "bob", assigneeUserId: null, createdByAgentId: null } as Issue;

describe("MailboxWorkItem", () => {
  let root: Root;
  let container: HTMLDivElement;
  const button = (name: string) => [...container.querySelectorAll("button")].find((entry) => entry.textContent?.trim() === name)!;
  const click = (name: string) => act(async () => { button(name).click(); });
  const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const write = (text: string) => act(async () => {
    const field = container.querySelector("textarea")!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    api.get.mockResolvedValue(issue);
    api.listComments.mockResolvedValue([{ id: "c", body: "Three options are attached.", createdAt: new Date() }]);
    api.addComment.mockResolvedValue({}); api.update.mockResolvedValue({}); api.close.mockResolvedValue({});
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => root.render(<QueryClientProvider client={client}><ul>
      <MailboxWorkItem companyId="co" meta="Question" agents={agents} agentMap={new Map()} currentUserId="greg"
        work={{ key: "i1", issueId: "t1", identifier: "MAD-1", title: "Pick a logo", need: "Which logo?", interactionId: "i1", approvalId: null }} />
    </ul></QueryClientProvider>));
    await act(async () => container.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    await settle();
    await settle();
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  it("shows the decision, the description and the latest comment in place", () => {
    expect(container.querySelector("[data-testid=decision]")?.textContent).toBe("i1");
    expect(container.textContent).toContain("Choose one of three logos.");
    expect(container.textContent).toContain("Three options are attached.");
  });

  it("asks a question without deciding or moving the task", async () => {
    expect(button("Ask a question").disabled).toBe(true);
    await write("What sizes?");
    await click("Ask a question");
    await settle();
    expect(api.addComment).toHaveBeenCalledWith("t1", "What sizes?");
    expect(api.update).not.toHaveBeenCalled();
    expect(api.close).not.toHaveBeenCalled();
  });

  it("sends a stopped task back with the reason and withdraws the request", async () => {
    await write("Use our colors");
    await click("Send back to Bob");
    await settle();
    expect(api.update).toHaveBeenCalledWith("t1", { status: "todo", comment: "Use our colors" });
    expect(api.close).toHaveBeenCalledWith("co", "issue_thread_interaction", "i1", { mode: "withdraw", reason: "Use our colors" });
  });

  it("reassigns to another agent", async () => {
    expect(button("Reassign task").disabled).toBe(true);
    await click("Pick Priya");
    await click("Reassign task");
    await settle();
    expect(api.update).toHaveBeenCalledWith("t1", { assigneeAgentId: "priya", assigneeUserId: null, status: "todo" });
  });

  it("keeps the message and shows the error when the task change fails", async () => {
    api.update.mockRejectedValue(new Error("nope"));
    await write("Use our colors");
    await click("Send back to Bob");
    await settle();
    expect(container.querySelector("[role=alert]")).not.toBeNull();
    expect(container.querySelector("textarea")!.value).toBe("Use our colors");
    expect(api.close).not.toHaveBeenCalled();
  });
});
