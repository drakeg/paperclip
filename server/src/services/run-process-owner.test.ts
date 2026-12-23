import { describe, expect, it, vi } from "vitest";
import type { ProcessProbe } from "./owner-proof.js";
import type { ControllerInstanceState } from "./controller-instance-lease.js";
import { proveRunProcessGone } from "./run-process-owner.js";

const now = new Date("2026-12-22T12:00:00.000Z");
const controller = { bootId: "old-boot", pid: 7, hostHash: "old-container", processStartedAt: null, ownsPidNamespace: true };
const run = (overrides: Record<string, unknown> = {}) => ({
  processPid: 4242, processGroupId: 4242, processStartedAt: new Date("2026-12-22T10:00:00.000Z"),
  processHostHash: "old-container", controllerProcess: controller as Record<string, unknown>,
  updatedAt: new Date("2026-12-22T11:00:00.000Z"), ...overrides,
});
const probe = (state: ControllerInstanceState | null) => ({
  bootId: "new-boot", host: "new-host", processSpace: "new-container",
  pidExists: vi.fn(() => true), processGroupExists: vi.fn(() => true), readStartedAt: vi.fn(async () => null),
  controllerInstance: vi.fn(async () => state),
}) satisfies ProcessProbe;

describe("a child of a replaced container", () => {
  it.each(["stopped", "fenced"] as const)("is gone once its server is %s, without probing this container's PIDs", async state => {
    const os = probe(state);
    expect(await proveRunProcessGone(run(), "test", os, now)).toEqual({ verdict: "gone", reason: "pid_namespace_ended" });
    expect(os.controllerInstance).toHaveBeenCalledWith("old-boot", run().updatedAt);
    expect(os.pidExists).not.toHaveBeenCalled();
  });

  it("waits while a stopped server's container may still be shutting down", async () => {
    expect(await proveRunProcessGone(run({ updatedAt: new Date(now.getTime() - 30_000) }), "test", probe("stopped"), now))
      .toEqual({ verdict: "alive", reason: "controller_lease_grace" });
  });

  it.each(["live", "expired", null] as const)("stays unprovable when its server's lease is %s", async state => {
    expect(await proveRunProcessGone(run(), "test", probe(state), now))
      .toEqual({ verdict: "unprovable", reason: "different_process_space" });
  });

  it.each([
    ["the server did not own its PID namespace", { controllerProcess: { ...controller, ownsPidNamespace: undefined } }],
    ["the child ran in another PID space than the server", { processHostHash: "somewhere-else" }],
    ["the child ran in a remote sandbox", { processHostHash: "remote" }],
    ["no server was recorded", { controllerProcess: null }],
  ])("stays unprovable when %s", async (_name, overrides) => {
    expect((await proveRunProcessGone(run(overrides), "test", probe("stopped"), now))?.verdict).toBe("unprovable");
  });
});
