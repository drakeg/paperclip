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

/** Serialize generations because shared local Ollama daemons are memory-bound. */
export async function withSerializedLocalInference<T>(work: () => Promise<T>): Promise<T> {
  const previous = inferenceTail;
  let release!: () => void;
  inferenceTail = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try { return await work(); } finally { release(); }
}
