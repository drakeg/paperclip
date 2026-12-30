import { Blocks, Brain, SquareKanban, type LucideIcon } from "lucide-react";
import { useCompany } from "@/context/CompanyContext";
import { usePluginSlots } from "@/plugins/slots";

export interface PluginPageLink { pluginKey: string; to: string; label: string; icon: LucideIcon }
type Slot = { type: string; pluginKey: string; displayName: string; routePath?: string };

const ICONS: Record<string, LucideIcon> = { "madmallard.hindsight": Brain, "madmallard.mallarddesk": SquareKanban };

/** Apps that ask for a sidebar entry and have a page to open. The router only adds
 * the company to its own routes, so these links carry it themselves. */
export function pluginPageLinks(slots: readonly Slot[], companyPrefix: string): PluginPageLink[] {
  return slots.filter(({ type }) => type === "sidebar").flatMap(({ pluginKey, displayName }) => {
    const page = slots.find((slot) => slot.type === "page" && slot.pluginKey === pluginKey && slot.routePath);
    return page ? [{ pluginKey, to: `/${companyPrefix}/${page.routePath}`, label: displayName, icon: ICONS[pluginKey] ?? Blocks }] : [];
  });
}

export function usePluginPages(): PluginPageLink[] {
  const { selectedCompany } = useCompany();
  const { slots } = usePluginSlots({ slotTypes: ["sidebar", "page"] });
  return selectedCompany ? pluginPageLinks(slots, selectedCompany.issuePrefix) : [];
}
