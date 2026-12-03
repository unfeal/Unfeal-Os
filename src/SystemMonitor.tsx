import { useEffect, useState } from "react";

export type SystemSample = {
  idle: number; total: number; usedGiB: number; totalGiB: number;
  cpuModel: string; threads: number; uptime: number;
};
export type GraphicsSample = {
  name: string; temperature: number | null; load: number | null;
  usedMiB: number | null; totalMiB: number | null;
};
export type StorageSample = { volume: string; totalGiB: number; freeGiB: number };

const historyLimit = 40;
const number = new Intl.NumberFormat("de-AT", { maximumFractionDigits: 1 });
const time = new Intl.DateTimeFormat("de-AT", { timeStyle: "medium" });

function percentage(value: number) {
  return Math.max(0, Math.min(100, value));
}

function Trend({ label, samples }: { label: string; samples: number[] }) {
  const points = samples.map((value, index) => {
    const x = (historyLimit - samples.length + index) * 300 / (historyLimit - 1);
    return `${x},${56 - value * .52}`;
  }).join(" ");
  return <figure className="monitor-trend">
    <svg viewBox="0 0 300 60" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 4H300 M0 30H300 M0 56H300" />
      {samples.length > 1 && <polyline points={points} />}
    </svg>
    <figcaption>{label} · {samples.length < 2 ? "Sammle Messwerte …" : `Maximum ${Math.round(Math.max(...samples))} %`}</figcaption>
  </figure>;
}

export default function SystemMonitor() {
  const [sample, setSample] = useState<SystemSample>();
  const [history, setHistory] = useState<Array<{ cpu: number; ram: number }>>([]);
  const [graphics, setGraphics] = useState<GraphicsSample[] | null>();
  const [storage, setStorage] = useState<StorageSample | null>();
  const [updatedAt, setUpdatedAt] = useState<Date>();
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    let previous: SystemSample | undefined;
    let metricsTimer: number;
    let hardwareTimer: number;

    async function readMetrics() {
      try {
        const next = await window.unfeal.system.metrics();
        if (!active) return;
        if (previous && next.total > previous.total) {
          const cpu = percentage(100 * (1 - (next.idle - previous.idle) / (next.total - previous.total)));
          const ram = percentage(100 * next.usedGiB / next.totalGiB);
          setHistory(current => [...current.slice(-(historyLimit - 1)), { cpu, ram }]);
        }
        setSample(next);
        setUpdatedAt(new Date());
        setError(false);
        previous = next;
      } catch {
        if (active) setError(true);
      }
      if (active) metricsTimer = window.setTimeout(readMetrics, 1500);
    }

    async function readHardware() {
      const [gpu, disk] = await Promise.all([
        window.unfeal.system.graphics().catch(() => null),
        window.unfeal.system.storage().catch(() => null)
      ]);
      if (!active) return;
      setGraphics(gpu);
      setStorage(disk);
      hardwareTimer = window.setTimeout(readHardware, 5000);
    }

    void readMetrics();
    void readHardware();
    return () => {
      active = false;
      window.clearTimeout(metricsTimer);
      window.clearTimeout(hardwareTimer);
    };
  }, []);

  const cpu = history.at(-1)?.cpu;
  const ram = sample ? percentage(100 * sample.usedGiB / sample.totalGiB) : undefined;
  const uptimeMinutes = sample ? Math.floor(sample.uptime / 60) : undefined;

  return <section className="system-monitor" aria-labelledby="system-monitor-title">
    <header className="monitor-header">
      <div>
        <h1 id="system-monitor-title">Systemmonitor</h1>
        <p>{updatedAt ? `Letzte Messung ${time.format(updatedAt)}` : "Verbinde mit dem System …"}</p>
      </div>
      {uptimeMinutes !== undefined && <div className="monitor-uptime">
        <small>Systemlaufzeit</small>
        <strong>{Math.floor(uptimeMinutes / 1440)} T · {Math.floor(uptimeMinutes / 60) % 24} Std · {uptimeMinutes % 60} Min</strong>
      </div>}
    </header>
    {error && <p role="alert">Die Auslastung konnte nicht aktualisiert werden.</p>}
    <div className="monitor-live-grid">
      <article className="settings-card monitor-card">
        <h2>CPU</h2>
        <strong className="monitor-value">{cpu === undefined ? "—" : `${Math.round(cpu)} %`}</strong>
        <p>{sample?.cpuModel || "Prozessor wird ermittelt"}{sample?.threads ? ` · ${sample.threads} logische Prozessoren` : ""}</p>
        <Trend label="CPU-Verlauf · ca. 1 Minute" samples={history.map(point => point.cpu)} />
      </article>
      <article className="settings-card monitor-card">
        <h2>Arbeitsspeicher</h2>
        <strong className="monitor-value">{ram === undefined ? "—" : `${Math.round(ram)} %`}</strong>
        <p>{sample ? `${number.format(sample.usedGiB)} von ${number.format(sample.totalGiB)} GiB belegt` : "Arbeitsspeicher wird ermittelt"}</p>
        <Trend label="RAM-Verlauf · ca. 1 Minute" samples={history.map(point => point.ram)} />
      </article>
    </div>
    <div className="monitor-live-grid">
      <article className="settings-card monitor-card">
        <h2>Systemlaufwerk {storage?.volume}</h2>
        {storage ? <>
          <strong className="monitor-value">{number.format(storage.freeGiB)} GiB frei</strong>
          <meter aria-label="Systemlaufwerk belegt" min={0} max={100} value={percentage(100 * (1 - storage.freeGiB / storage.totalGiB))} />
          <p>{number.format(storage.totalGiB)} GiB Gesamtkapazität</p>
        </> : <p>{storage === undefined ? "Speicherplatz wird ermittelt …" : "Speicherplatz konnte nicht abgefragt werden."}</p>}
      </article>
      {!graphics?.length && <article className="settings-card monitor-card">
        <h2>Grafik</h2>
        <p>{graphics === undefined ? "GPU-Sensoren werden abgefragt …" : "Keine NVIDIA-Sensordaten verfügbar."}</p>
      </article>}
      {graphics?.map((gpu, index) => <article className="settings-card monitor-card" key={`${gpu.name}-${index}`}>
        <h2>{gpu.name}</h2>
        <strong className="monitor-value">{gpu.temperature === null ? "—" : `${gpu.temperature} °C`}</strong>
        {gpu.load !== null && <label>GPU-Auslastung · {gpu.load} %
          <meter min={0} max={100} value={gpu.load} />
        </label>}
        {gpu.usedMiB !== null && gpu.totalMiB !== null && gpu.totalMiB > 0 && <label>
          VRAM · {number.format(gpu.usedMiB / 1024)} von {number.format(gpu.totalMiB / 1024)} GiB
          <meter min={0} max={100} value={percentage(100 * gpu.usedMiB / gpu.totalMiB)} />
        </label>}
      </article>)}
    </div>
  </section>;
}
