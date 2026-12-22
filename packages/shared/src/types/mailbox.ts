export const MAILBOX_BOXES = ["inbox", "sent", "history"] as const;
export type MailboxBox = (typeof MAILBOX_BOXES)[number];

/** Requests that name no recipient. Anyone may answer them, so nobody is told about them. */
export const UNADDRESSED_MAILBOX = "unaddressed";

export interface MailboxSummary {
  /** The signed-in person's own mailbox. */
  me: { requests: number };
  unaddressed: { requests: number };
  /** One entry per agent, including agents whose mailbox is empty. */
  agents: { agentId: string; requests: number; tasks: number }[];
}

export interface MailboxItem {
  id: string;
  kind: string;
  status: string;
  title: string | null;
  excerpt: string | null;
  issueId: string;
  issueIdentifier: string | null;
  issueTitle: string;
  fromAgentId: string | null;
  fromUserId: string | null;
  toAgentId: string | null;
  toUserId: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface MailboxPage {
  items: MailboxItem[];
  hasMore: boolean;
}
