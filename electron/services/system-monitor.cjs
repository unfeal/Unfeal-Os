const os = require("node:os");
const path = require("node:path");
const { statfs } = require("node:fs/promises");
const { promisify } = require("node:util");
const run = promisify(require("node:child_process").execFile);
const gib = 1024 ** 3;

function metrics() {
  const cores = os.cpus();
  const cpu = cores.reduce((sum, core) => {
    sum.idle += core.times.idle;
    sum.total += Object.values(core.times).reduce((a, b) => a + b, 0);
    return sum;
  }, { idle: 0, total: 0 });
  const total = os.totalmem();
  return {
    ...cpu, usedGiB: (total - os.freemem()) / gib, totalGiB: total / gib,
    cpuModel: cores[0]?.model.trim() ?? "", threads: cores.length, uptime: os.uptime()
  };
}

async function graphics() {
  if (process.platform !== "win32") return null;
  const exe = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "nvidia-smi.exe");
  const result = await run(exe, ["--query-gpu=name,temperature.gpu,utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"], {
    windowsHide: true, timeout: 3000, maxBuffer: 4096
  }).catch(() => null);
  if (!result?.stdout.trim()) return null;
  const number = (value, max = Infinity) => (/^\d+(?:\.\d+)?$/.test(value) && Number(value) <= max ? Number(value) : null);
  return result.stdout.trim().split(/\r?\n/).map(line => {
    const [name, temperature, load, usedMiB, totalMiB] = line.split(",").map(value => value.trim());
    return { name, temperature: number(temperature, 130), load: number(load, 100),
      usedMiB: number(usedMiB), totalMiB: number(totalMiB) };
  });
}

async function temperature() {
  const gpus = await graphics();
  const values = gpus?.map(gpu => gpu.temperature).filter(value => value !== null);
  return values?.length ? Math.max(...values) : null;
}

async function storage() {
  const volume = process.platform === "win32" ? path.parse(process.env.SystemRoot || "C:\\Windows").root : "/";
  const info = await statfs(volume).catch(() => null);
  if (!info || info.blocks <= 0) return null;
  return {
    volume,
    totalGiB: info.blocks * info.bsize / gib,
    freeGiB: info.bavail * info.bsize / gib
  };
}

module.exports = { metrics, temperature, graphics, storage };
