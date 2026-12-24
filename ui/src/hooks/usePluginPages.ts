import { Blocks, Brain, SquareKanban, type LucideIcon } from "lucide-react";
import { usePluginSlots } from "@/plugins/slots";

export interface PluginPageLink { pluginKey: string; to: string; label: string; icon: LucideIcon }
type Slot = { type: string; pluginKey: string; displayName: string; routePath?: string };

const ICONS: Record<string, LucideIcon> = { "madmallard.hindsight": Brain, "madmallard.workstead": SquareKanban };

/** Apps that ask for a sidebar entry and have a page to open. */
export function pluginPageLinks(slots: readonly Slot[]): PluginPageLink[] {
  return slots.filter(({ type }) => type === "sidebar").flatMap(({ pluginKey, displayName }) => {
    const page = slots.find((slot) => slot.type === "page" && slot.pluginKey === pluginKey && slot.routePath);
    return page ? [{ pluginKey, to: `/${page.routePath}`, label: displayName, icon: ICONS[pluginKey] ?? Blocks }] : [];
  });
}

export function usePluginPages(): PluginPageLink[] {
  return pluginPageLinks(usePluginSlots({ slotTypes: ["sidebar", "page"] }).slots);
}
