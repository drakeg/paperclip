import { readdirSync, readFileSync } from "node:fs";

/** One process, as `/proc/<pid>/stat` reports it. */
export type ProcEntry = { pid: number; parentPid: number; startTicks: number; command: string };

/** Container inits that exit, and so end their PID namespace, when their main child exits. */
const CONTAINER_INITS = new Set(["tini", "tini-static", "docker-init"]);

/**
 * Whether the exit of process `pid` ends its whole PID namespace.
 *
 * True when the process is PID 1, or when only container inits stand between
 * it and PID 1 and it is the main child of each. The kernel kills every process
 * in a namespace when PID 1 exits, so no child of such a server can outlive it.
 *
 * An init also adopts orphans. The main child is the one that started first:
 * every adopted process descends from it. A tie is resolved by the lower PID.
 */
export function detectPidNamespaceOwnership(pid: number, entries: readonly ProcEntry[]): boolean {
  const byPid = new Map(entries.map(entry => [entry.pid, entry]));
  let current = byPid.get(pid);
  for (let depth = 0; current && depth < 8; depth += 1) {
    if (current.pid === 1) return true;
    const parent = byPid.get(current.parentPid);
    if (!parent || !CONTAINER_INITS.has(parent.command)) return false;
    const [mainChild] = entries.filter(entry => entry.parentPid === parent.pid)
      .sort((left, right) => left.startTicks - right.startTicks || left.pid - right.pid);
    if (mainChild !== current) return false;
    current = parent;
  }
  return false;
}

function readProcEntries(): ProcEntry[] {
  return readdirSync("/proc").filter(name => /^\d+$/.test(name)).flatMap(name => {
    try {
      const stat = readFileSync(`/proc/${name}/stat`, "utf8");
      // The command is in parentheses and can itself contain spaces and parentheses.
      const open = stat.indexOf("("), close = stat.lastIndexOf(")");
      const fields = stat.slice(close + 2).split(" ");
      const entry = { pid: Number(name), command: stat.slice(open + 1, close),
        parentPid: Number(fields[1]), startTicks: Number(fields[19]) };
      return Number.isInteger(entry.parentPid) && Number.isFinite(entry.startTicks) ? [entry] : [];
    } catch {
      return []; // The process exited during the scan.
    }
  });
}

/** Reads the answer for this process. False when it cannot be read. */
export function currentProcessOwnsPidNamespace(): boolean {
  if (process.platform !== "linux") return false;
  try {
    return detectPidNamespaceOwnership(process.pid, readProcEntries());
  } catch {
    return false;
  }
}
