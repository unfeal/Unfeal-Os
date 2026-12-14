import { useEffect, useState, type FormEvent } from "react";

export type CliAuthMode = "cli" | "api";
export type CliAgentSnapshot = {
  executable: string;
  authMode: CliAuthMode;
  folder: string;
  run?: {
    status: "running" | "stopping" | "completed" | "stopped" | "failed";
    events: string[];
    answer: string;
    error: string;
    folder: string;
  };
};

export type CliAgentProvider = "codex" | "claude";
export type CliAgentReport = { source: CliAgentProvider; text: string };
export type CliAgentApi = {
  snapshot: () => Promise<CliAgentSnapshot>;
  checkAuth: () => Promise<boolean>;
  choose: (kind: "executable" | "folder") => Promise<CliAgentSnapshot>;
  start: (prompt: string, write: boolean) => Promise<CliAgentSnapshot>;
  stop: () => Promise<void>;
};

const statusLabels = {
  running: "Auftrag läuft …",
  stopping: "Auftrag wird gestoppt …",
  completed: "Auftrag abgeschlossen.",
  stopped: "Auftrag gestoppt.",
  failed: "Auftrag fehlgeschlagen."
};

export default function JarvisCliAgent({ provider, onReport }: {
  provider: CliAgentProvider;
  onReport?: (report: CliAgentReport) => void;
}) {
  const [state, setState] = useState<CliAgentSnapshot>({ executable: "", folder: "", authMode: "cli" });
  const [prompt, setPrompt] = useState("");
  const [write, setWrite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const api = window.unfeal[provider];
  const label = provider === "claude" ? "Claude Code" : "Codex";

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    async function read() {
      try {
        const latest = await api.snapshot();
        if (active) setState(latest);
      } catch {
        if (active) setError("Der Agentenstatus konnte nicht geladen werden.");
      } finally {
        if (active) timer = window.setTimeout(read, 700);
      }
    }
    void read();
    return () => { active = false; window.clearTimeout(timer); };
  }, [api]);

  async function act(action: () => Promise<CliAgentSnapshot>) {
    setBusy(true);
    setError("");
    try { setState(await action()); }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }

  const { executable, folder, run } = state;
  const working = run?.status === "running" || run?.status === "stopping";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void act(() => api.start(prompt, write));
  }

  return <section className="jarvis-cli" aria-label={`${label}-Agent`}>
    <h2>{label}-Agent</h2>
    {provider === "claude" && <p>
      Lesetools · {state.authMode === "api" ? "Anthropic-API-Schlüssel aus den Einstellungen" : "Anmeldung der lokalen Claude-Code-CLI"}.
      Gelesene Inhalte können an Anthropic gesendet werden.
    </p>}
    <div className="jarvis-controls">
      <button type="button" disabled={busy || working} onClick={() => void act(() => api.choose("executable"))}>{label}-CLI wählen</button>
      <button type="button" disabled={busy || working} onClick={() => void act(() => api.choose("folder"))}>Projektordner wählen</button>
    </div>
    {executable && <div><small>CLI</small> <code>{executable}</code></div>}
    {folder && <div><small>Projekt</small> <code>{folder}</code></div>}
    <form onSubmit={submit}>
      <label>Auftrag
        <textarea value={prompt} onChange={event => setPrompt(event.target.value)} maxLength={20000} rows={3}
          required disabled={working} placeholder="Erkläre mir, warum der Build fehlschlägt." />
      </label>
      <div className="jarvis-controls">
        {provider === "codex" && <label><span><input type="checkbox" checked={write} disabled={busy || working} onChange={event => setWrite(event.target.checked)} /> Dateien bearbeiten</span></label>}
        <button type="submit" disabled={busy || working || !executable || !folder || !prompt.trim()}>An {label} delegieren</button>
        {working && <button type="button" disabled={busy || run.status === "stopping"} onClick={() => void act(async () => {
          await api.stop();
          return api.snapshot();
        })}>Stoppen</button>}
      </div>
    </form>
    {error && <div role="alert">{error}</div>}
    {run && <>
      <div role="status">{statusLabels[run.status]}</div>
      {run.folder !== folder && <small>Auftrag für {run.folder}</small>}
      {run.events.length > 0 && <pre aria-label={`${label}-Aktivität`}>{run.events.join("\n")}</pre>}
      {run.answer && <pre aria-label={`${label}-Antwort`}>{run.answer}</pre>}
      {run.status === "completed" && run.answer && onReport && (
        <button type="button" onClick={() => onReport({ source: provider, text: run.answer })}>Bericht ins Jarvis-Team übernehmen</button>
      )}
      {run.error && <pre role="alert">{run.error}</pre>}
    </>}
  </section>;
}
