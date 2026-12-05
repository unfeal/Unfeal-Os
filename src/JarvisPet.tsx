import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import "./jarvis-pet.css";

type Activity = "idle" | "listening" | "thinking" | "speaking" | "failed";
type Gesture = "greeting" | "jumping" | "running-left" | "running-right";
type Pet = { name: string; sheet: Blob; rows: 9 | 11 };

const animations = {
  idle: { row: 0, frames: 6, duration: 1440 },
  "running-right": { row: 1, frames: 8, duration: 1060 },
  "running-left": { row: 2, frames: 8, duration: 1060 },
  greeting: { row: 3, frames: 4, duration: 640 },
  jumping: { row: 4, frames: 5, duration: 740 },
  failed: { row: 5, frames: 8, duration: 1440 },
  listening: { row: 6, frames: 6, duration: 960 },
  thinking: { row: 7, frames: 6, duration: 720 },
  speaking: { row: 8, frames: 6, duration: 840 },
};

const gestureLabels: Record<Gesture, string> = {
  greeting: "Hallo!",
  jumping: "Springt",
  "running-left": "Läuft nach links",
  "running-right": "Läuft nach rechts",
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
  const [gesture, setGesture] = useState<{ name: Gesture; play: number }>();
  const [look, setLook] = useState<number>();
  const fileInput = useRef<HTMLInputElement>(null);
  const sprite = useRef<HTMLSpanElement>(null);
  const gestureTimer = useRef<number | undefined>(undefined);
  const playCount = useRef(0);

  useEffect(() => () => window.clearTimeout(gestureTimer.current), []);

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
      window.clearTimeout(gestureTimer.current);
      setGesture(undefined);
      setLook(undefined);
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
      window.clearTimeout(gestureTimer.current);
      setGesture(undefined);
      setLook(undefined);
      setPet(imported);
      showPet(true);
    } catch {
      setError("Das Haustier konnte lokal nicht gespeichert werden.");
    } finally {
      setSaving(false);
    }
  }

  function playGesture(name: Gesture) {
    window.clearTimeout(gestureTimer.current);
    setGesture({ name, play: ++playCount.current });
    const loops = name === "greeting" ? 2 : 1;
    gestureTimer.current = window.setTimeout(() => setGesture(undefined), loops * animations[name].duration);
  }

  function followPointer(event: PointerEvent<HTMLDivElement>) {
    if (pet?.rows !== 11 || activity !== "idle" || event.pointerType !== "mouse" ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const bounds = sprite.current?.getBoundingClientRect();
    if (!bounds) return;
    const x = event.clientX - (bounds.left + bounds.width / 2);
    const y = event.clientY - (bounds.top + bounds.height / 2);
    setLook(Math.hypot(x, y) < 12 ? undefined : (Math.round(Math.atan2(x, -y) * 8 / Math.PI) + 16) % 16);
  }

  const state = gesture?.name ?? activity;
  const lookFrame = state === "idle" && pet?.rows === 11 ? look : undefined;
  const { row, frames, duration } = animations[state];
  const spriteRow = lookFrame === undefined ? row : 9 + Math.floor(lookFrame / 8);

  return (
    <div className="jarvis-pet" onPointerMove={followPointer} onPointerLeave={() => setLook(undefined)}>
      {visible && pet && url && <>
        <button className="jarvis-pet-greet" type="button" onClick={() => playGesture("greeting")} aria-label={`${pet.name} begrüßen`}>
          <span ref={sprite} key={gesture?.play ?? state} className="jarvis-pet-sprite" data-activity={lookFrame === undefined ? state : "look"} aria-hidden="true" style={{
            backgroundImage: `url("${url}")`,
            backgroundSize: `800% ${pet.rows * 100}%`,
            "--pet-row": `${100 * spriteRow / (pet.rows - 1)}%`,
            "--pet-look-frame": lookFrame === undefined ? undefined : `${100 * (lookFrame % 8) / 7}%`,
            "--pet-loops": gesture?.name === "greeting" ? 2 : gesture || state === "failed" ? 1 : "infinite",
            "--pet-last-frame": `${100 * (frames - 1) / 7}%`,
            "--pet-frames": frames,
            "--pet-duration": `${duration}ms`,
          } as CSSProperties} />
          <span>{pet.name}</span>
        </button>
        <div className="jarvis-pet-actions" role="group" aria-label="Haustier-Animationen">
          <button type="button" onClick={() => playGesture("running-left")} aria-label="Nach links laufen" title="Nach links laufen">←</button>
          <button type="button" onClick={() => playGesture("jumping")}>Springen</button>
          <button type="button" onClick={() => playGesture("running-right")} aria-label="Nach rechts laufen" title="Nach rechts laufen">→</button>
        </div>
        <span className="jarvis-pet-greeting" role="status">{gesture ? gestureLabels[gesture.name] : ""}</span>
      </>}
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
