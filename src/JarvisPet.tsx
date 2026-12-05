import { useEffect, useRef, useState } from "react";
import "./jarvis-pet.css";

type Activity = "idle" | "listening" | "thinking" | "speaking";

const preferenceKey = "unfeal-jarvis-pet";

export default function JarvisPet({ activity }: { activity: Activity }) {
  const [visible, setVisible] = useState(() => localStorage.getItem(preferenceKey) === "true");
  const [greeting, setGreeting] = useState(false);
  const greetingTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(greetingTimer.current), []);

  function greet() {
    window.clearTimeout(greetingTimer.current);
    setGreeting(true);
    greetingTimer.current = window.setTimeout(() => setGreeting(false), 1800);
  }

  return (
    <div className="jarvis-pet">
      {visible && <button className="jarvis-pet-greet" type="button" onClick={greet} aria-label="Nox begrüßen">
        <span className="jarvis-pet-stage" data-activity={activity} data-greeting={greeting} aria-hidden="true">
          <span className="jarvis-pet-shadow" />
          <span className="jarvis-pet-fox">
            <span className="jarvis-pet-tail" />
            <span className="jarvis-pet-head">
              <span className="jarvis-pet-eyes" />
              <span className="jarvis-pet-nose" />
            </span>
          </span>
        </span>
        <span>Nox</span>
      </button>}
      {visible && <span className="jarvis-pet-greeting" role="status">{greeting ? "Hallo!" : ""}</span>}
      <label className="jarvis-pet-setting">
        <input type="checkbox" checked={visible} onChange={(event) => {
          const checked = event.target.checked;
          localStorage.setItem(preferenceKey, String(checked));
          if (!checked) {
            window.clearTimeout(greetingTimer.current);
            setGreeting(false);
          }
          setVisible(checked);
        }} />
        Haustier anzeigen
      </label>
    </div>
  );
}
