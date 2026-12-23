import type { CompanyMemoryInsights, CompanyMemoryOverview, CompanyMemoryPage } from "@paperclipai/shared";
import { api } from "./client";

const base = (companyId: string) => `/companies/${companyId}/memory`;

export const companyMemoryApi = {
  overview: (companyId: string) => api.get<CompanyMemoryOverview>(base(companyId)),
  insights: (companyId: string) => api.get<CompanyMemoryInsights>(`${base(companyId)}/insights`),
  list: (companyId: string, space: string, offset = 0) =>
    api.get<CompanyMemoryPage>(`${base(companyId)}/items?space=${encodeURIComponent(space)}&offset=${offset}`),
  search: (companyId: string, q: string, space?: string) =>
    api.get<CompanyMemoryPage>(`${base(companyId)}/search?q=${encodeURIComponent(q)}${space ? `&space=${encodeURIComponent(space)}` : ""}`),
  save: (companyId: string, space: string, text: string) => api.post<{ saved: true }>(`${base(companyId)}/items`, { space, text }),
  forget: (companyId: string, space: string, itemId: string) =>
    api.delete<{ forgotten: true }>(`${base(companyId)}/items/${itemId}?space=${encodeURIComponent(space)}`),
};
