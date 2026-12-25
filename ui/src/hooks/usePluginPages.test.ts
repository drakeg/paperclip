import { describe, expect, it } from "vitest";
import { pluginPageLinks } from "./usePluginPages";

describe("pluginPageLinks", () => {
  it("links each app that has both a sidebar entry and a page", () => {
    const links = pluginPageLinks([
      { type: "sidebar", pluginKey: "a", displayName: "Alpha" }, { type: "page", pluginKey: "a", displayName: "Alpha page", routePath: "alpha" },
      { type: "sidebar", pluginKey: "no-page", displayName: "Nowhere" }, { type: "page", pluginKey: "no-link", displayName: "Hidden", routePath: "hidden" },
    ], "MAD");
    expect(links.map(({ to, label }) => [to, label])).toEqual([["/MAD/alpha", "Alpha"]]);
  });
});
