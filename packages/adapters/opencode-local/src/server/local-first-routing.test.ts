import { describe, expect, it } from "vitest";
import { resolveLocalFirstRoute } from "./local-first-routing.js";

describe("local-first routing", () => {
  it("requires verified local evidence when enabled", () => {
    expect(() => resolveLocalFirstRoute({ localFirst: true }, {})).toThrow(/OLLAMA_VERIFIED/);
  });
  it("uses verified Ollama before fallback", () => {
    expect(resolveLocalFirstRoute({ localFirst: true, fallbackModel: "openrouter/x" }, { PAPERCLIP_OLLAMA_VERIFIED: "1" })).toMatchObject({ model: "ollama/qwen3:4b", fallback: false, ollamaHost: "http://host.docker.internal:11434" });
  });
  it("logs a routeable fallback decision", () => {
    expect(resolveLocalFirstRoute({ localFirst: true, fallbackModel: "openrouter/x" }, {})).toMatchObject({ model: "openrouter/x", fallback: true });
  });
});
