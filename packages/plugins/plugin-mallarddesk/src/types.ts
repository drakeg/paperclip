export const STATUSES = ["backlog", "todo", "doing", "done"] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = { backlog: "Backlog", todo: "To do", doing: "In progress", done: "Done" };
export const PRIORITIES = ["low", "normal", "high"] as const;
export type Priority = (typeof PRIORITIES)[number];

export interface Project { id: string; name: string; pages: number; tasks: Record<Status, number> }
export interface Ticket {
  id: string; project_id: string; title: string; description: string; status: Status; priority: Priority; updated_at: string;
  references: { provider: string; external_id: string; url: string }[];
}
export interface Doc { id: string; project_id: string; title: string; body: string; version: number; updated_at: string }
export interface Overview { configured: boolean; available: boolean; reason: string | null; address: string | null; needsConnect: boolean; openUrl: string | null; space: string | null; projects: Project[]; updates?: Updates }
/** Whether MallardDesk tells this Paperclip of changes at once, and why not. */
export interface Updates { on: boolean; problem: string | null }
