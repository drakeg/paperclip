import { describe, expect, it } from "vitest";
import type { CompanyMemorySpace } from "@paperclipai/shared";
import { groupSpaces, memoryView, spaceDescription } from "./Memory";

const space = (id: string, kind: CompanyMemorySpace["kind"], name: string): CompanyMemorySpace => ({ id, kind, name, count: 0, lastSavedAt: null });

describe("Memory", () => {
  it("groups spaces in a fixed order and hides empty groups", () => {
    const groups = groupSpaces([space("knowledge:eng", "knowledge", "Engineering"), space("agent:1", "agent", "Bob"), space("company", "company", "Whole company")]);
    expect(groups.map((group) => group.label)).toEqual(["Company", "Agents", "Documents"]);
  });
  it("says whose memory it is", () => {
    expect(spaceDescription(space("agent:1", "agent", "Bob"))).toBe("Lessons only Bob uses.");
  });
  it("opens the list for a search or a space, and the overview otherwise", () => {
    expect(memoryView(new URLSearchParams("space=company"))).toBe("browse");
    expect(memoryView(new URLSearchParams("view=map&q=cargo"))).toBe("browse");
    expect(memoryView(new URLSearchParams("view=map"))).toBe("map");
    expect(memoryView(new URLSearchParams("view=nonsense"))).toBe("overview");
  });
});
