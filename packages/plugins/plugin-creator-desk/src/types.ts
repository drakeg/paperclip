/** What the page shows. Shapes follow Creator Desk's docs/AGENT-ACCESS.md; only the fields used here are listed. */
export interface Channel { title: string; views: number | null; subscribers: number | null; videos: number | null; syncedAt: string }
export interface ReviewVideo {
  videoId: string; title: string; focus: ("packaging" | "opening")[];
  clicks: { ok: boolean; ctr: number | null; typical?: number; impressions: number | null } | null;
  opening: { watching: number } | null;
}
export interface Insight { threadId: string; kind: "question" | "request" | "problem"; text: string; videoId: string | null; publishedAt: string }
export interface Topic { phrase: string; viewers: number; covered: string | null }
export interface Change { channel: string | null; videoId: string; title: string; kind: "upload" | "breakout" | "speed" | "title" | "thumbnail"; noticedAt: string; titleBefore: string | null; views: number | null }
export interface Idea { id: string; title: string; hook: string; status: string; updatedAt: string; next: string | null }
/** Kept in Paperclip, so the page can say which agent suggested what. */
export interface Proposal { agent: string; kind: "draft" | "idea"; title: string; videoId: string | null; at: string }

export interface Overview {
  configured: boolean;
  /** Why Creator Desk could not be read, in words for a person. */
  problem: string | null;
  readAt: string | null;
  proposals: Proposal[];
  data: null | {
    channel: Channel | null; connected: boolean;
    review: { total: number; videos: ReviewVideo[] };
    asked: { total: number; insights: Insight[]; topics: Topic[] };
    changes: { total: number; changes: Change[] };
    ideas: { total: number; ideas: Idea[] };
  };
}
