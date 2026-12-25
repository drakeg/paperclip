import { describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { LocalInferenceCancelledError, resolveLocalFirstRoute, stopLocalProcessOnAbort, withSerializedLocalInference } from "./local-first-routing.js";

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

describe("local model queue", () => {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

  it("never starts a run stopped while it waits, and keeps the rest in order", async () => {
    const order: string[] = [];
    let finishFirst!: () => void;
    const first = withSerializedLocalInference(async () => {
      order.push("first"); await new Promise<void>((resolve) => { finishFirst = resolve; }); order.push("first done");
    });
    const stop = new AbortController();
    const second = withSerializedLocalInference(async () => { order.push("second"); }, stop.signal);
    const third = withSerializedLocalInference(async () => { order.push("third"); }, new AbortController().signal);
    await tick();
    stop.abort();
    // The stopped run leaves at once; the next still waits for the one running.
    await expect(second).rejects.toBeInstanceOf(LocalInferenceCancelledError);
    await tick();
    expect(order).toEqual(["first"]);
    finishFirst();
    await Promise.all([first, third]);
    expect(order).toEqual(["first", "first done", "third"]);
  });

  it("frees the queue after work fails", async () => {
    await expect(withSerializedLocalInference(async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    await expect(withSerializedLocalInference(async () => "next")).resolves.toBe("next");
  });

  it.skipIf(process.platform === "win32").each(["before", "after"])("ends the process group when Stop lands just %s the spawn", async (when) => {
    const stop = new AbortController();
    const guard = stopLocalProcessOnAbort(stop.signal, 200);
    if (when === "before") stop.abort();
    const child = spawn("sh", ["-c", "trap '' TERM; sleep 30 & wait; wait"], { detached: true, stdio: "ignore" });
    const closed = new Promise<NodeJS.Signals | null>((resolve) => child.once("close", (_code, signal) => resolve(signal)));
    guard.spawned({ pid: child.pid!, processGroupId: child.pid! });
    if (when === "after") stop.abort();
    await closed;
    guard.settle();
    expect(() => process.kill(-child.pid!, 0)).toThrow();
  });
});
