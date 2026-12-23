import type { heartbeatRuns } from "@paperclipai/db";
import { readControllerProcess } from "./controller-process-identity.js";
import { CONTROLLER_LEASE_FENCE_GRACE_MS, CONTROLLER_LEASE_TTL_MS } from "./controller-instance-lease.js";
import { currentProcessProbe, proveOwnerGone, type LocalOwnerStamp, type OwnerProof, type ProcessProbe } from "./owner-proof.js";
import { runProcessOwnerStamp } from "./native-runtime/native-owner-stamps.js";

/** The process identity a heartbeat run records for its adapter child
 * (`persistHeartbeatRunProcessMetadata`). */
export type RunProcessIdentity = Pick<typeof heartbeatRuns.$inferSelect,
  "processPid" | "processGroupId" | "processStartedAt" | "processHostHash">
  /** With these, a child of a replaced container can also be proven gone. */
  & Partial<Pick<typeof heartbeatRuns.$inferSelect, "controllerProcess" | "updatedAt">>;

/** How long after a run's last write a stopped server's container may still be shutting down. */
const NAMESPACE_STOP_GRACE_MS = CONTROLLER_LEASE_TTL_MS + CONTROLLER_LEASE_FENCE_GRACE_MS;

/**
 * The owner stamp the lost-process reapers judge a run's adapter child by.
 *
 * It is the shared `runProcessOwnerStamp` (native-owner-stamps.ts) with the
 * one-release local proof for rows saved before `process_host_hash` (#19871,
 * #19883; single-host servers only). A row that recorded only a process group
 * is judged by that group: its leader's PID is the group id. The active
 * execution reaper, the orphan sweep and hot-restart adoption all read it, so
 * they reach one verdict for one row.
 *
 * Returns null when the run recorded no process.
 */
export function lostProcessOwnerStamp(run: RunProcessIdentity, scope: string): LocalOwnerStamp | null {
  const pid = run.processPid ?? run.processGroupId ?? null;
  if (pid === null) return null;
  return runProcessOwnerStamp({ ...run, processPid: pid }, scope, { legacyFallback: true });
}

/** Proves whether a run's adapter child is gone. Null when no process was
 * recorded. `unprovable` never releases the run: its operator action is Stop. */
export async function proveRunProcessGone(run: RunProcessIdentity, scope: string,
  probe: ProcessProbe = currentProcessProbe(), now = new Date()): Promise<OwnerProof | null> {
  const stamp = lostProcessOwnerStamp(run, scope);
  if (!stamp) return null;
  const proof = await proveOwnerGone(stamp, probe);
  return proof.reason === "different_process_space" ? await provePidNamespaceEnded(run, probe, now) ?? proof : proof;
}

/**
 * A replaced container has another PID space, so its PIDs say nothing here.
 * Its server answers for it instead: when that server was the container's main
 * process and its lease shows that it stopped or was fenced, the kernel ended
 * the namespace and every child in it. Null when that is not proven.
 */
async function provePidNamespaceEnded(run: RunProcessIdentity, probe: ProcessProbe, now: Date): Promise<OwnerProof | null> {
  const controller = readControllerProcess(run.controllerProcess);
  if (!controller?.ownsPidNamespace || controller.hostHash !== run.processHostHash || !run.updatedAt
    || !probe.controllerInstance) return null;
  const instance = await probe.controllerInstance(controller.bootId, run.updatedAt);
  const settling = instance === "grace"
    // A server records its stop just before it exits. Fencing already waits this long.
    || (instance === "stopped" && now.getTime() - run.updatedAt.getTime() < NAMESPACE_STOP_GRACE_MS);
  if (settling) return { verdict: "alive", reason: "controller_lease_grace" };
  return instance === "stopped" || instance === "fenced" ? { verdict: "gone", reason: "pid_namespace_ended" } : null;
}
