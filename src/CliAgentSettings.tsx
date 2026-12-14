import { useEffect, useState } from "react";
import type { CliAgentProvider, CliAgentSnapshot, CliAuthMode } from "./JarvisCliAgent";

export default function CliAgentSettings({ provider }: { provider: CliAgentProvider }) {
  const [settings, setSettings] = useState<CliAgentSnapshot>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const api = window.unfeal[provider];
  const claude = provider === "claude";
  const label = claude ? "Claude Code" : "Codex CLI";

  useEffect(() => {
    let active = true;
    api.snapshot().then(
      value => { if (active) setSettings(value); },
      () => { if (active) setError("CLI-Einstellungen konnten nicht geladen werden."); }
    );
    return () => { active = false; };
  }, [api]);

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try { await action(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }

  const executable = settings?.executable;
  const loginArgs = claude ? "auth login" : "login";
  const loginCommand = executable?.includes("\\")
    ? `& '${executable.replaceAll("'", "''")}' ${loginArgs}`
    : `${provider} ${loginArgs}`;

  return <section className="settings-card jarvis-cli" aria-label={`${label} einrichten`}>
    <h2>{label}</h2>
    <div className="jarvis-controls">
      <button type="button" disabled={busy} onClick={() => void act(async () => {
        setSettings(await api.choose("executable"));
      })}>Programmdatei wählen</button>
    </div>
    {executable && <p><code>{executable}</code></p>}
    {claude && <label>Anmeldung für Jarvis
      <select value={settings?.authMode ?? "cli"} disabled={busy || !settings}
        onChange={event => {
          const value = event.target.value as CliAuthMode;
          void act(async () => { setSettings(await window.unfeal.claude.setAuthMode(value)); });
        }}>
        <option value="cli">Anmeldung der lokalen CLI</option>
        <option value="api">Anthropic-API-Schlüssel aus UNFEAL</option>
      </select>
    </label>}
    {settings?.authMode === "cli" && <>
      <p>Bei Bedarf im Terminal anmelden: <code>{loginCommand}</code></p>
      <button type="button" disabled={busy || !executable} onClick={() => void act(async () => {
        setNotice(await api.checkAuth() ? "Die CLI ist angemeldet." : "Die CLI meldet keine aktive Anmeldung.");
      })}>CLI-Anmeldung prüfen</button>
    </>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
