import { useState } from "react";

export default function JarvisCliAnything() {
  const [adapter, setAdapter] = useState("");
  const [argumentLines, setArgumentLines] = useState("");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");
  const [output, setOutput] = useState<{ stdout: string; stderr: string } | null>(null);
  const args = argumentLines.split(/\r?\n/).filter((line) => line.trim());

  async function chooseAdapter() {
    setPending(true);
    setStatus("");
    try {
      const selected = await window.unfeal.jarvis.chooseCliHarness();
      if (selected) {
        setAdapter(selected);
        setArgumentLines("");
        setOutput(null);
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Der Adapter konnte nicht ausgewählt werden.");
    } finally {
      setPending(false);
    }
  }

  async function run(command: string[]) {
    setPending(true);
    setOutput(null);
    setStatus("Warte auf Freigabe oder Ausgabe …");
    try {
      const result = await window.unfeal.jarvis.runCliHarness(command);
      if (result) {
        setOutput(result);
        setStatus(result.exitCode === 0 ? "Befehl abgeschlossen." : `Befehl mit Exitcode ${result.exitCode} beendet.`);
      } else {
        setStatus("Ausführung abgebrochen.");
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Ausführung fehlgeschlagen.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="jarvis-cli" aria-labelledby="jarvis-cli-title">
      <h2 id="jarvis-cli-title">CLI-Anything</h2>
      <div className="jarvis-controls">
        <button type="button" onClick={chooseAdapter} disabled={pending}>{adapter ? "Adapter wechseln" : "Installierten Adapter auswählen"}</button>
        {adapter && <button type="button" onClick={() => run(["--help"])} disabled={pending}>Befehlshilfe anzeigen</button>}
      </div>
      {adapter && <form onSubmit={(event) => { event.preventDefault(); if (args.length && !pending) void run(args); }}>
        <code>{adapter}</code>
        <label>
          Ein Argument pro Zeile
          <textarea rows={4} value={argumentLines} maxLength={2000} spellCheck={false} disabled={pending}
            onChange={(event) => setArgumentLines(event.target.value)} />
        </label>
        <div className="jarvis-controls">
          <button type="submit" disabled={pending || !args.length}>Befehl ausführen</button>
        </div>
      </form>}
      <div role="status">{status}</div>
      {output?.stdout && <pre aria-label="Ausgabe" tabIndex={0}>{output.stdout}</pre>}
      {output?.stderr && <pre aria-label="Diagnoseausgabe" tabIndex={0}>{output.stderr}</pre>}
    </section>
  );
}
