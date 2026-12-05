import { useEffect, useRef, useState, type CSSProperties } from "react";
import "./jarvis-pet.css";

type Activity = "idle" | "listening" | "thinking" | "speaking";
type Pet = { name: string; sheet: Blob; rows: 9 | 11 };

const animations = {
  idle: { row: 0, frames: 6, duration: 1440 },
  greeting: { row: 3, frames: 4, duration: 640 },
  listening: { row: 6, frames: 6, duration: 960 },
  thinking: { row: 7, frames: 6, duration: 720 },
  speaking: { row: 8, frames: 6, duration: 840 },
};

const preferenceKey = "unfeal-jarvis-pet";

async function petStorage<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("unfeal-jarvis-pet", 1);
    request.onupgradeneeded = () => { request.result.createObjectStore("pet"); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction("pet", mode);
      const request = action(transaction.objectStore("pet"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export default function JarvisPet({ activity }: { activity: Activity }) {
  const [visible, setVisible] = useState(() => localStorage.getItem(preferenceKey) === "true");
  const [pet, setPet] = useState<Pet>();
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [greeting, setGreeting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const greetingTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(greetingTimer.current), []);

  useEffect(() => {
    let active = true;
    void petStorage<Pet | undefined>("readonly", store => store.get("active")).then(
      stored => { if (active) setPet(stored); },
      () => { if (active) setError("Das gespeicherte Haustier konnte nicht geladen werden."); },
    ).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!pet) return;
    const imageUrl = URL.createObjectURL(pet.sheet);
    setUrl(imageUrl);
    return () => URL.revokeObjectURL(imageUrl);
  }, [pet]);

  function showPet(checked: boolean) {
    localStorage.setItem(preferenceKey, String(checked));
    if (!checked) {
      window.clearTimeout(greetingTimer.current);
      setGreeting(false);
    }
    setVisible(checked);
  }

  async function importPet(file: File) {
    setError("");
    setSaving(true);
    try {
      if (!/\.(png|webp)$/i.test(file.name) || file.size > 16 * 1024 * 1024) {
        setError("Wähle ein ChatGPT-Spritesheet als PNG oder WebP mit höchstens 16 MB.");
        return;
      }
      const image = await createImageBitmap(file).catch(() => undefined);
      if (!image) {
        setError("Das Bild konnte nicht geöffnet werden.");
        return;
      }
      const { width, height } = image;
      image.close();
      if (width !== 1536 || (height !== 1872 && height !== 2288)) {
        setError("Das Spritesheet muss 1536 × 1872 oder 1536 × 2288 Pixel groß sein.");
        return;
      }
      const name = file.name.replace(/(?:[-_ ]spritesheet)?\.(?:png|webp)$/i, "").trim().slice(0, 40) || "Haustier";
      const imported: Pet = { name, rows: height === 1872 ? 9 : 11, sheet: file };
      await petStorage("readwrite", store => store.put(imported, "active"));
      setPet(imported);
      showPet(true);
    } catch {
      setError("Das Haustier konnte lokal nicht gespeichert werden.");
    } finally {
      setSaving(false);
    }
  }

  function greet() {
    window.clearTimeout(greetingTimer.current);
    setGreeting(true);
    greetingTimer.current = window.setTimeout(() => setGreeting(false), 2 * animations.greeting.duration);
  }

  const state = greeting ? "greeting" : activity;
  const { row, frames, duration } = animations[state];

  return (
    <div className="jarvis-pet">
      {visible && pet && url && <button className="jarvis-pet-greet" type="button" onClick={greet} aria-label={`${pet.name} begrüßen`}>
        <span key={state} className="jarvis-pet-sprite" data-activity={state} aria-hidden="true" style={{
          backgroundImage: `url("${url}")`,
          backgroundSize: `800% ${pet.rows * 100}%`,
          backgroundPositionY: `${100 * row / (pet.rows - 1)}%`,
          "--pet-last-frame": `${100 * (frames - 1) / 7}%`,
          "--pet-frames": frames,
          "--pet-duration": `${duration}ms`,
        } as CSSProperties} />
        <span>{pet.name}</span>
      </button>}
      {visible && pet && <span className="jarvis-pet-greeting" role="status">{greeting ? "Hallo!" : ""}</span>}
      {pet && <label className="jarvis-pet-setting">
        <input type="checkbox" checked={visible} onChange={event => showPet(event.target.checked)} />
        Haustier anzeigen
      </label>}
      <button type="button" disabled={loading || saving} onClick={() => fileInput.current?.click()}>
        {pet ? "Haustier ersetzen" : "ChatGPT-Haustier importieren"}
      </button>
      <input ref={fileInput} type="file" accept=".png,.webp" hidden onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void importPet(file);
      }} />
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
