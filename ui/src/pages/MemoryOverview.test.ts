import { describe, expect, it } from "vitest";
import { summarizeMemory } from "./MemoryOverview";

describe("Hindsight overview", () => {
  it("keeps memory facts separate from documents and passages", () => {
    expect(summarizeMemory([{id:"company",kind:"company",name:"Company",count:7,lastSavedAt:null},{id:"knowledge:eng",kind:"knowledge",name:"Engineering",count:2,passageCount:55,lastSavedAt:null}])).toMatchObject({memories:7,documents:2,passages:55});
  });
  it("does not invent missing passage counts", () => {
    expect(summarizeMemory([{id:"knowledge:eng",kind:"knowledge",name:"Engineering",count:2,lastSavedAt:null}]).passages).toBeNull();
  });
});
