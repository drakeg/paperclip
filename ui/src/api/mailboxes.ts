import type { MailboxBox, MailboxPage, MailboxSummary } from "@paperclipai/shared";
import { api } from "./client";

export const mailboxesApi = {
  summary: (companyId: string) => api.get<MailboxSummary>(`/companies/${companyId}/mailboxes`),
  list: (companyId: string, owner: string, box: MailboxBox, offset = 0) =>
    api.get<MailboxPage>(`/companies/${companyId}/mailboxes/${encodeURIComponent(owner)}?box=${box}&offset=${offset}`),
};
