import { useEffect, useRef, useState, type FormEvent } from "react";
import { usePluginAction } from "@paperclipai/plugin-sdk/ui";
import { DEFAULT_ADDRESS } from "../mallarddesk.js";

const PLUGIN = "/api/plugins/madmallard.mallarddesk";
const SECRET_NAME = "MallardDesk connection";
/** Connections made before the rename keep their secret, so connecting again renews it instead of adding a second. */
const SECRET_NAMES = [SECRET_NAME, "Workstead connection"];
type Config = Record<string, unknown>;
type SecretRef = { type: "secret_ref"; secretId: string; version: "latest" };

const problem = (error: unknown) => error instanceof Error ? error.message : (error as { message?: string } | null)?.message ?? "Something went wrong";

async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, { credentials: "include", ...(body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const result = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok) throw new Error(response.status === 403 ? "Only a Paperclip admin can connect MallardDesk" : result?.error ?? "Paperclip couldn't save the connection");
  return result as T;
}
const readConfig = async (companyId: string) => (await api<{ configJson?: Config } | null>(`${PLUGIN}/config?companyId=${companyId}`))?.configJson ?? {};

/** Keeps the connection as an encrypted company secret, reusing the same one when connecting again. */
async function saveConnection(companyId: string, url: string, token: string) {
  const [config, secrets] = await Promise.all([readConfig(companyId), api<{ id: string; name: string; status?: string }[]>(`/api/companies/${companyId}/secrets`)]);
  const existing = secrets.find((secret) => SECRET_NAMES.includes(secret.name) && secret.status !== "deleted");
  const secret = existing ? await api<{ id: string }>(`/api/secrets/${existing.id}/rotate`, { value: token })
    : await api<{ id: string }>(`/api/companies/${companyId}/secrets`, { name: SECRET_NAME, value: token, description: "Made by the Connect button on the MallardDesk page" });
  const apiToken: SecretRef = { type: "secret_ref", secretId: secret.id, version: "latest" };
  await api(`${PLUGIN}/config`, { companyId, configJson: { ...config, mallarddeskUrl: url, apiToken } });
}

/** Finishes an approval when MallardDesk sends the person back here. */
export function useConnectReturn(companyId: string, onConnected: () => void) {
  const finish = usePluginAction("finish-connect");
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const handled = useRef(false);
  useEffect(() => {
    const params = new URLSearchParams(location.search), result = params.get("connect");
    if (!result || !companyId || handled.current) return;
    handled.current = true;
    // The code works once; take it out of the address and history straight away.
    history.replaceState(history.state, "", location.pathname);
    if (result !== "approved") { setState({ busy: false, error: "MallardDesk wasn't connected. You can try again whenever you like." }); return; }
    setState({ busy: true, error: null });
    void (async () => {
      const { url, token } = await finish({ companyId, code: params.get("code"), state: params.get("state") }) as { url: string; token: string };
      await saveConnection(companyId, url, token);
    })().then(() => { setState({ busy: false, error: null }); onConnected(); }, (error: unknown) => setState({ busy: false, error: problem(error) }));
  }, [companyId, finish, onConnected]);
  return state;
}

export function ConnectForm({ companyId, address, message }: { companyId: string; address: string | null; message: string | null }) {
  const start = usePluginAction("start-connect");
  const [value, setValue] = useState(address ?? DEFAULT_ADDRESS), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(null);
    try { location.assign((await start({ companyId, address: value, returnTo: location.origin + location.pathname }) as { approveUrl: string }).approveUrl); }
    catch (reason) { setError(problem(reason)); setBusy(false); }
  };
  return <form className="mma-card" style={{ maxWidth: 560 }} onSubmit={(event) => void submit(event)}>
    <div><h2>Connect your MallardDesk</h2><p className="mma-muted">Sign in to MallardDesk, pick a workspace, and you come straight back here.</p></div>
    <label>MallardDesk address<input value={value} inputMode="url" autoComplete="url" placeholder="https://mallarddesk.vercel.app" onChange={(event) => setValue(event.target.value)} /></label>
    {(error ?? message) && <p role="alert" className="mma-error">{error ?? message}</p>}
    <div className="mma-row"><button type="submit" className="mma-btn mma-primary" disabled={busy || !value.trim()}>{busy ? "Opening MallardDesk…" : "Connect"}</button></div>
  </form>;
}

export function DisconnectButton({ companyId, onDone }: { companyId: string; onDone: () => void }) {
  const disconnect = usePluginAction("disconnect");
  const [state, setState] = useState<"idle" | "asking" | "busy">("idle"), [error, setError] = useState<string | null>(null);
  const run = async () => {
    setState("busy"); setError(null);
    try {
      await disconnect({ companyId });
      const { apiToken: _ended, ...rest } = await readConfig(companyId);
      await api(`${PLUGIN}/config`, { companyId, configJson: rest });
      onDone();
    } catch (reason) { setError(problem(reason)); }
    setState("idle");
  };
  if (state === "idle") return <>{error && <span role="alert" className="mma-small mma-error">{error}</span>}<button type="button" className="mma-btn mma-sm" onClick={() => setState("asking")}>Disconnect</button></>;
  return <><span className="mma-small">Agents lose MallardDesk too. Nothing in it is deleted.</span><button type="button" className="mma-btn mma-sm mma-danger" disabled={state === "busy"} onClick={() => void run()}>Disconnect</button>
    <button type="button" className="mma-btn mma-sm" disabled={state === "busy"} onClick={() => setState("idle")}>Keep</button></>;
}
