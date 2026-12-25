import { isValidOpenCodeModelId } from "../index.js";

const DEFAULT_LOCAL_MODEL = "ollama/qwen3:4b";
export const DEFAULT_LOCAL_OLLAMA_HOST = "http://host.docker.internal:11434";
let inferenceTail: Promise<void> = Promise.resolve();

export type LocalFirstRoute = { model: string; fallback: boolean; reason: string; ollamaHost?: string };

/** Resolve routing from explicit runtime evidence; never infer that Ollama is local. */
export function resolveLocalFirstRoute(config: Record<string, unknown>, env: Record<string, string>): LocalFirstRoute {
  const enabled = config.localFirst === true || env.PAPERCLIP_LOCAL_FIRST === "1";
  const configured = typeof config.model === "string" ? config.model.trim() : "";
  if (!enabled) return { model: configured, fallback: false, reason: "local-first disabled for this rollout" };

  const localModel = (typeof config.localModel === "string" && config.localModel.trim()) || env.PAPERCLIP_LOCAL_MODEL || DEFAULT_LOCAL_MODEL;
  const fallbackModel = (typeof config.fallbackModel === "string" && config.fallbackModel.trim()) || env.PAPERCLIP_LOCAL_FALLBACK_MODEL || "";
  const verified = env.PAPERCLIP_OLLAMA_VERIFIED === "1";
  const ollamaHost = env.PAPERCLIP_OLLAMA_HOST?.trim() || DEFAULT_LOCAL_OLLAMA_HOST;
  if (verified && isValidOpenCodeModelId(localModel)) return { model: localModel, fallback: false, reason: `verified local Ollama at ${ollamaHost}`, ollamaHost };
  if (fallbackModel && isValidOpenCodeModelId(fallbackModel)) {
    return { model: fallbackModel, fallback: true, reason: verified ? "local model invalid" : "local Ollama not verified" };
  }
  throw new Error("Local-first routing requires PAPERCLIP_OLLAMA_VERIFIED=1 and a valid Ollama model; no fallback is configured.");
}

/** The run was stopped before its turn came, so `work` was never called. */
export class LocalInferenceCancelledError extends Error {
  constructor() {
    super("Run stopped while waiting for its turn on the local model");
    this.name = "LocalInferenceCancelledError";
  }
}

/** Serialize generations because shared local Ollama daemons are memory-bound.
 * A run stopped while it waits leaves at once and never starts its work. Its
 * place in line still follows the run ahead, so two never overlap. */
export async function withSerializedLocalInference<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) throw new LocalInferenceCancelledError();
  const previous = inferenceTail;
  let release!: () => void;
  inferenceTail = new Promise<void>((resolve) => { release = resolve; });
  let onAbort: (() => void) | undefined;
  try {
    await (signal ? Promise.race([previous, new Promise<void>((resolve) => {
      onAbort = resolve;
      signal.addEventListener("abort", onAbort, { once: true });
    })]) : previous);
  } finally {
    if (onAbort) signal?.removeEventListener("abort", onAbort);
  }
  if (signal?.aborted) {
    void previous.then(release);
    throw new LocalInferenceCancelledError();
  }
  try { return await work(); } finally { release(); }
}

/** Close the gap between the last stop check and the spawn: a Stop that found
 * no process to end must still end the one that was just starting. */
export function stopLocalProcessOnAbort(signal: AbortSignal | undefined, graceMs: number) {
  let target: number | null = null;
  let stopped = false;
  let killTimer: NodeJS.Timeout | undefined;
  const send = (name: NodeJS.Signals) => {
    try { process.kill(target!, name); } catch { /* It already exited. */ }
  };
  const stop = () => {
    if (!signal?.aborted || target === null || stopped) return;
    stopped = true;
    send("SIGTERM");
    killTimer = setTimeout(() => send("SIGKILL"), graceMs);
    killTimer.unref();
  };
  signal?.addEventListener("abort", stop, { once: true });
  return {
    spawned(meta: { pid: number; processGroupId?: number | null }) {
      target = meta.processGroupId && meta.processGroupId > 1 ? -meta.processGroupId : meta.pid;
      stop();
    },
    /** Call once the process has closed; its ID may be reused after that. */
    settle() {
      signal?.removeEventListener("abort", stop);
      if (killTimer) clearTimeout(killTimer);
      target = null;
    },
  };
}
