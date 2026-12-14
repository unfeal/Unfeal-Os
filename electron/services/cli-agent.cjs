const { spawn, execFile } = require("node:child_process");
const { createInterface } = require("node:readline");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

function claudeEnvironment(apiKey) {
  const credentials = /^(ANTHROPIC_(API_KEY|AUTH_TOKEN|BASE_URL)|CLAUDE_CODE_(OAUTH_TOKEN|SIMPLE|USE_BEDROCK|USE_VERTEX|USE_FOUNDRY))$/i;
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !credentials.test(name)));
  if (apiKey) {
    env.ANTHROPIC_API_KEY = apiKey;
    env.ANTHROPIC_BASE_URL = "https://api.anthropic.com";
  }
  return env;
}

function createCliAgent(provider) {
  const claude = provider === "claude";
  const label = claude ? "Claude Code" : "Codex";
  let executable = "";
  let authMode = "cli";
  let settingsFile;
  let folder = "";
  let active;
  let run;

  function snapshot() {
    return { executable, authMode, folder, run };
  }

  function loadSettings(file) {
    settingsFile = file;
    try {
      const saved = JSON.parse(fs.readFileSync(file, "utf8"));
      if (typeof saved?.executable === "string" && path.isAbsolute(saved.executable) &&
          path.basename(saved.executable).toLowerCase() === (process.platform === "win32" ? `${provider}.exe` : provider)) {
        executable = saved.executable;
      }
      if (claude && saved?.authMode === "api") authMode = "api";
    } catch (error) {
      if (error.code !== "ENOENT") console.warn(`${label}: CLI-Einstellungen konnten nicht geladen werden.`);
    }
  }

  function saveSettings(nextExecutable, nextAuthMode) {
    if (active) throw new Error(`${label} arbeitet bereits an einem Auftrag.`);
    const pending = `${settingsFile}.${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(pending, JSON.stringify({ executable: nextExecutable, authMode: nextAuthMode }), { flag: "wx" });
      fs.renameSync(pending, settingsFile);
    } finally {
      fs.rmSync(pending, { force: true });
    }
    executable = nextExecutable;
    authMode = nextAuthMode;
    return snapshot();
  }

  function checkAuth() {
    if (!executable) throw new Error(`Wähle zuerst die ${label}-Programmdatei.`);
    const args = claude ? ["auth", "status", "--json"] : ["login", "status"];
    return new Promise((resolve, reject) => {
      execFile(executable, args, {
        cwd: path.dirname(executable),
        env: claude ? claudeEnvironment() : process.env,
        windowsHide: true, timeout: 10000, maxBuffer: 16384
      }, (error, stdout) => {
        if (error && error.code !== 1) {
          reject(new Error(`Der Anmeldestatus von ${label} konnte nicht geprüft werden.`));
          return;
        }
        if (claude) {
          try {
            const { loggedIn } = JSON.parse(stdout);
            if (typeof loggedIn !== "boolean") throw new Error("Missing status");
            resolve(loggedIn);
          } catch {
            reject(new Error("Claude Code hat keinen gültigen Anmeldestatus zurückgegeben."));
          }
          return;
        }
        resolve(!error);
      });
    });
  }

  function stop() {
    if (!active || active.stopping) return;
    const operation = active;
    const child = operation.child;
    if (child.exitCode !== null || child.signalCode !== null) return;
    operation.stopping = true;
    operation.run.status = "stopping";
    if (process.platform === "win32" && child.pid) {
      const taskkill = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "taskkill.exe");
      execFile(taskkill, ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, timeout: 5000 }, error => {
        if (error && child.exitCode === null && child.signalCode === null) child.kill();
      });
    } else {
      child.kill();
    }
  }

  function start(prompt, write, apiKey) {
    if (active) throw new Error(`${label} arbeitet bereits an einem Auftrag.`);
    if (!executable || !folder) throw new Error(`Wähle die ${label}-CLI und einen Projektordner.`);
    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 20000 || typeof write !== "boolean") {
      throw new Error("Gib einen Auftrag mit bis zu 20.000 Zeichen ein.");
    }
    if (claude && write) throw new Error("Claude Code kann hier nur Lesetools verwenden.");
    const useApi = claude && authMode === "api";
    if (useApi && !apiKey) throw new Error("Hinterlege zuerst einen Anthropic-API-Schlüssel in den Einstellungen.");
    const args = claude ? [
      useApi ? "--bare" : "--safe-mode", "--print", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
      "--permission-mode", "plan", "--tools", "Read,Glob,Grep", "--disallowedTools", "mcp__*"
    ] : [
      "--ask-for-approval", "never", "exec", "--json",
      "--sandbox", write ? "workspace-write" : "read-only", "-"
    ];
    const env = claude ? claudeEnvironment(useApi ? apiKey : undefined) : process.env;
    const child = spawn(executable, args, { cwd: folder, env, windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"] });

    const result = run = { status: "running", events: [], answer: "", error: "", folder };
    const operation = active = { child, run: result, stopping: false };
    let failed = false;
    let receivedResult = false;
    let diagnostics = "";
    const redact = text => typeof text === "string" && useApi ? text.replaceAll(apiKey, "[API-Schlüssel]") : text;
    function append(text) {
      text = redact(text);
      if (typeof text !== "string" || !text.trim()) return;
      result.events.push(text.slice(0, 1000));
      if (result.events.length > 80) result.events.shift();
    }

    createInterface({ input: child.stdout, crlfDelay: Infinity }).on("line", line => {
      let event;
      try { event = JSON.parse(line); } catch { return; }
      if (!event || typeof event !== "object") return;
      if (claude) {
        if (event.type === "system" && event.subtype === "init") {
          append("Claude Code ist gestartet.");
        } else if (event.type === "assistant" && Array.isArray(event.message?.content)) {
          for (const block of event.message.content) {
            if (block?.type === "tool_use") append(`Werkzeug: ${block.name}`);
          }
        } else if (event.type === "stream_event" && event.event?.delta?.type === "text_delta" && typeof event.event.delta.text === "string") {
          result.answer = redact(result.answer + event.event.delta.text).slice(0, 24000);
        } else if (event.type === "result") {
          receivedResult = true;
          if (event.is_error || event.subtype !== "success") {
            failed = true;
            const detail = (Array.isArray(event.errors) && event.errors.find(error => typeof error === "string")) ||
              (typeof event.result === "string" ? event.result : "");
            result.error = (redact(detail) || "Claude Code konnte den Auftrag nicht abschließen.").slice(0, 2500);
          } else if (typeof event.result === "string") {
            result.answer = redact(event.result).slice(0, 24000);
          }
        }
        return;
      }
      const item = event.item;
      if (event.type === "item.started" && item?.type === "command_execution") {
        append(`Befehl: ${item.command}`);
      } else if (event.type === "item.completed" && item?.type === "command_execution" && item.exit_code !== 0) {
        append(`Befehl beendet (Code ${item.exit_code ?? "unbekannt"}): ${item.command}`);
      } else if (event.type === "item.completed" && item?.type === "file_change" && Array.isArray(item.changes)) {
        for (const change of item.changes.slice(0, 80)) {
          if (typeof change?.path === "string") append(`Datei: ${change.path}`);
        }
      } else if (event.type === "item.completed" && item?.type === "agent_message" && typeof item.text === "string") {
        result.answer = item.text.slice(0, 24000);
      } else if (event.type === "turn.failed") {
        failed = true;
        result.error = String(event.error?.message || "Codex konnte den Auftrag nicht abschließen.").slice(0, 2500);
      } else if (event.type === "error") {
        append(event.message);
      }
    });
    child.stderr.setEncoding("utf8").on("data", chunk => { diagnostics = (diagnostics + chunk).slice(-2500); });
    child.on("error", error => { result.error = `${label} konnte nicht gestartet werden (${error.code || "Prozessfehler"}).`; });
    child.on("close", code => {
      clearTimeout(timer);
      if (active === operation) active = undefined;
      if (operation.stopping) {
        result.status = "stopped";
      } else if (code === 0 && !failed && !result.error && (!claude || receivedResult)) {
        result.status = "completed";
      } else {
        result.status = "failed";
        result.error ||= redact(diagnostics.trim()) || `${label} wurde ohne gültiges Ergebnis beendet (Code ${code ?? "unbekannt"}).`;
      }
    });
    child.stdin.on("error", () => {});
    child.stdin.end(prompt.trim());
    const timer = setTimeout(() => {
      result.error = "Zeitlimit von 30 Minuten erreicht.";
      stop();
    }, 30 * 60 * 1000);
    timer.unref();
    return snapshot();
  }

  return {
    snapshot, start, stop, loadSettings, checkAuth,
    setExecutable(value) { return saveSettings(value, authMode); },
    setAuthMode(mode) {
      if (!claude || !["cli", "api"].includes(mode)) throw new Error("Ungültige CLI-Anmeldung.");
      return saveSettings(executable, mode);
    },
    setFolder(value) { folder = value; return snapshot(); },
    reset() { stop(); folder = ""; run = undefined; }
  };
}

module.exports = { createCliAgent };
