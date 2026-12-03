import { useEffect, useState, type FormEvent } from "react";

type Settings = { projectId: string; model: string; noteIds: string[] };
type Job = Settings & {
  enabled: boolean;
  running: boolean;
  error: string;
  reports: Array<{ at: string; text: string }>;
};

export type BackgroundJarvisApi = {
  list: () => Promise<Job[]>;
  models: () => Promise<string[]>;
  configure: (settings: Settings) => Promise<void>;
  setEnabled: (projectId: string, enabled: boolean) => Promise<void>;
  run: (projectId: string) => Promise<void>;
};

const emptySettings: Settings = { projectId: "", model: "", noteIds: [] };
const reportDate = new Intl.DateTimeFormat("de-AT", { dateStyle: "medium", timeStyle: "short" });

export default function BackgroundJarvis({ projects }: { projects: Array<{ id: string; name: string }> }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [notes, setNotes] = useState<Array<{ id: string; title: string }>>([]);
  const [models, setModels] = useState<string[]>([]);
  const [settings, setSettings] = useState(emptySettings);
  const [error, setError] = useState("");
  const [modelStatus, setModelStatus] = useState("Ollama-Modelle werden geladen …");
  const [busy, setBusy] = useState(false);
  const api = window.unfeal.background;

  async function loadModels() {
    try {
      const available = await api.models();
      setModels(available);
      setModelStatus(available.length ? "" : "In Ollama sind keine lokalen Modelle installiert.");
    } catch {
      setModelStatus("Ollama ist nicht erreichbar.");
    }
  }

  useEffect(() => {
    let mounted = true;
    async function refresh() {
      try {
        const latest = await api.list();
        if (mounted) setJobs(latest);
      } catch {
        if (mounted) setError("Hintergrundaufträge konnten nicht geladen werden.");
      }
    }
    void refresh();
    void loadModels();
    void window.unfeal.knowledge.documents.list().then(setNotes).catch(() => {
      if (mounted) setError("Wissensnotizen konnten nicht geladen werden.");
    });
    const timer = window.setInterval(() => { void refresh(); }, 2500);
    return () => { mounted = false; window.clearInterval(timer); };
  }, []);

  function chooseProject(projectId: string) {
    const job = jobs.find(item => item.projectId === projectId);
    setSettings({ projectId, model: job?.model ?? models[0] ?? "", noteIds: job?.noteIds ?? [] });
  }

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
      setJobs(await api.list());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  const model = settings.model || models[0] || "";
  const validProject = projects.some(project => project.id === settings.projectId);
  const availableNotes = new Set(notes.map(note => note.id));
  const noteIds = settings.noteIds.filter(id => availableNotes.has(id));
  const anyRunning = jobs.some(job => job.running);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void act(() => api.configure({ ...settings, model, noteIds }));
  }

  return (
    <section className="background-jarvis" aria-labelledby="background-jarvis-title">
      <h2 id="background-jarvis-title">Jarvis im Hintergrund</h2>
      <p>Jarvis prüft alle 30 Sekunden die Projektbeschreibung und ausgewählte Wissensnotizen.
        Bei Änderungen erstellt Ollama einen Bericht. Unter Windows läuft der Auftrag bei geschlossenem Fenster im Infobereich weiter.</p>
      {projects.length > 0 && (
        <form className="background-jarvis-form" onSubmit={save}>
          <label>
            Projekt
            <select required value={validProject ? settings.projectId : ""} onChange={event => chooseProject(event.target.value)}>
              <option value="">Projekt auswählen</option>
              {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </label>
          <label>
            Lokales Ollama-Modell
            <select required value={model} onChange={event => setSettings({ ...settings, model: event.target.value })}>
              <option value="">Modell auswählen</option>
              {model && !models.includes(model) && <option value={model} disabled>{model} (nicht verfügbar)</option>}
              {models.map(name => <option key={name}>{name}</option>)}
            </select>
          </label>
          {modelStatus && <div className="background-jarvis-actions">
            <small>{modelStatus}</small>
            <button type="button" onClick={() => void loadModels()}>Modelle neu laden</button>
          </div>}
          {validProject && notes.length > 0 && (
            <fieldset>
              <legend>Wissensnotizen ({noteIds.length}/4)</legend>
              <div className="background-jarvis-notes">
                {notes.map(note => {
                  const checked = noteIds.includes(note.id);
                  return <label key={note.id}>
                    <input type="checkbox" checked={checked} disabled={!checked && noteIds.length >= 4}
                      onChange={() => setSettings({ ...settings, noteIds: checked ? noteIds.filter(id => id !== note.id) : [...noteIds, note.id] })} />
                    {note.title}
                  </label>;
                })}
              </div>
            </fieldset>
          )}
          <div className="background-jarvis-actions">
            <button type="submit" disabled={busy || !validProject || !models.includes(model)}>Auftrag speichern und aktivieren</button>
          </div>
        </form>
      )}
      {error && <div role="alert">{error}</div>}
      {jobs.map(job => {
        const project = projects.find(item => item.id === job.projectId);
        const state = !project ? "Projekt entfernt" : job.running ? "Bericht wird erstellt" : job.enabled ? "Aktiv" : "Pausiert";
        return (
          <article className="background-jarvis-job" key={job.projectId}>
            <h3>{project?.name ?? "Ehemaliges Projekt"}</h3>
            <small>{state} · {job.model}</small>
            {job.error && <div role="status">{job.error}</div>}
            {project && <div className="background-jarvis-actions">
              <button type="button" disabled={busy} onClick={() => chooseProject(job.projectId)}>Bearbeiten</button>
              <button type="button" disabled={busy} onClick={() => void act(() => api.setEnabled(job.projectId, !job.enabled))}>
                {job.enabled ? "Pausieren" : "Fortsetzen"}
              </button>
              <button type="button" disabled={busy || anyRunning || !job.enabled}
                onClick={() => void act(() => api.run(job.projectId))}>Jetzt Bericht erstellen</button>
            </div>}
            {job.reports.map(report => (
              <details key={report.at}>
                <summary>Bericht vom {reportDate.format(new Date(report.at))}</summary>
                <div className="background-jarvis-report">{report.text}</div>
              </details>
            ))}
          </article>
        );
      })}
    </section>
  );
}
