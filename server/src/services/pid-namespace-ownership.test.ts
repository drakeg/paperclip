import { describe, expect, it } from "vitest";
import { detectPidNamespaceOwnership, type ProcEntry } from "./pid-namespace-ownership.js";

const entries = (...rows: Array<[pid: number, ppid: number, start: number, comm: string]>): ProcEntry[] =>
  rows.map(([pid, parentPid, startTicks, command]) => ({ pid, parentPid, startTicks, command }));

describe("detectPidNamespaceOwnership", () => {
  it("accepts a server that is PID 1 or the main child of a container init", () => {
    expect(detectPidNamespaceOwnership(1, entries([1, 0, 10, "node"]))).toBe(true);
    expect(detectPidNamespaceOwnership(7, entries([1, 0, 10, "tini"], [7, 1, 11, "node"], [90, 1, 500, "codex"]))).toBe(true);
  });

  it("accepts Docker's own init in front of the image's tini", () => {
    expect(detectPidNamespaceOwnership(8, entries([1, 0, 10, "docker-init"], [7, 1, 11, "tini"], [8, 7, 12, "node"]))).toBe(true);
  });

  it("rejects a server whose exit leaves the namespace running", () => {
    // A normal Linux host, a shell wrapper, and a server that init only adopted.
    expect(detectPidNamespaceOwnership(700, entries([1, 0, 1, "systemd"], [700, 1, 90, "node"]))).toBe(false);
    expect(detectPidNamespaceOwnership(9, entries([1, 0, 1, "tini"], [7, 1, 2, "sh"], [9, 7, 3, "node"]))).toBe(false);
    expect(detectPidNamespaceOwnership(50, entries([1, 0, 1, "tini"], [7, 1, 2, "sh"], [50, 1, 80, "node"]))).toBe(false);
    expect(detectPidNamespaceOwnership(50, [])).toBe(false);
  });
});
