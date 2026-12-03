const fs = require("node:fs/promises");
const { randomBytes, randomUUID, scrypt, timingSafeEqual } = require("node:crypto");
const derive = require("node:util").promisify(scrypt);
const sessionDuration = 60 * 60 * 1000;

function createLocalAccount(file, onExpire = () => {}) {
  let session = null;
  let expiryTimer;
  let restored;
  let busy = false;

  async function read() {
    try { return JSON.parse(await fs.readFile(file, "utf8")); }
    catch (error) { if (error.code === "ENOENT") return null; throw error; }
  }

  function currentSession() {
    if (session && session.expiresAt <= Date.now()) {
      clearTimeout(expiryTimer);
      session = null;
      onExpire();
    }
    return session;
  }

  function setSession(record) {
    clearTimeout(expiryTimer);
    session = null;
    const remaining = record?.expiresAt - Date.now();
    if (!Number.isSafeInteger(remaining) || remaining <= 0 || remaining > sessionDuration) return;
    session = { user: record.name, expiresAt: record.expiresAt };
    expiryTimer = setTimeout(currentSession, remaining);
    expiryTimer.unref();
  }

  function restore() {
    restored ??= read().then(setSession).catch(error => {
      restored = undefined;
      throw error;
    });
    return restored;
  }

  async function write(record) {
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, JSON.stringify(record), { flag: "wx", mode: 0o600 });
      await fs.rename(temporary, file);
    } finally {
      await fs.rm(temporary, { force: true });
    }
  }

  async function status() {
    await restore();
    const registered = Boolean(await read());
    return { registered, user: null, expiresAt: null, ...currentSession() };
  }

  async function authenticate(mode, name, password) {
    if (busy) throw new Error("Bitte warte auf den laufenden Vorgang.");
    if (typeof name !== "string" || !name.trim() || name.length > 64 ||
        typeof password !== "string" || password.length < 8 || password.length > 256) {
      throw new Error("Gib einen Namen und ein Passwort mit 8 bis 256 Zeichen ein.");
    }
    busy = true;
    try {
      await restore();
      let stored = await read();
      name = name.trim();
      if (mode === "register") {
        if (stored) throw new Error("Für dieses Windows-Profil gibt es bereits ein Konto.");
        const salt = randomBytes(32).toString("hex");
        const hash = (await derive(password, salt, 64)).toString("hex");
        stored = { name, salt, hash };
      } else {
        if (!stored) throw new Error("Lege zuerst ein lokales Konto an.");
        const actual = await derive(password, stored.salt, 64);
        const expected = Buffer.from(stored.hash, "hex");
        if (expected.length !== actual.length || !timingSafeEqual(expected, actual) || stored.name !== name) {
          throw new Error("Name oder Passwort stimmt nicht.");
        }
      }
      stored.expiresAt = Date.now() + sessionDuration;
      if (mode === "register") {
        await fs.writeFile(file, JSON.stringify(stored), { flag: "wx", mode: 0o600 });
      } else {
        await write(stored);
      }
      setSession(stored);
      return { registered: true, user: name, expiresAt: stored.expiresAt };
    } finally { busy = false; }
  }

  return {
    get user() { return currentSession()?.user ?? null; },
    status,
    authenticate,
    async logout() {
      if (busy) throw new Error("Bitte warte auf den laufenden Vorgang.");
      busy = true;
      try {
        await restore();
        setSession(null);
        const stored = await read();
        if (stored && "expiresAt" in stored) {
          delete stored.expiresAt;
          await write(stored);
        }
      } finally { busy = false; }
    }
  };
}

module.exports = { createLocalAccount };
