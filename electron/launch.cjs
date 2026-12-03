const path = require("node:path");
const fs = require("node:fs/promises");
const { randomUUID } = require("node:crypto");
const { spawn } = require("node:child_process");

const appPath = path.join(__dirname, "..");

async function getElectronPath() {
  const electronPath = require("electron");
  if (process.platform !== "win32") return electronPath;

  const iconPath = path.join(appPath, "public", "unfeal-icon.ico");
  const brandedPath = path.join(path.dirname(electronPath), "UNFEAL OS.exe");
  const inputs = await Promise.all([electronPath, iconPath, __filename].map(file => fs.stat(file)));
  const latestInput = Math.max(...inputs.map(stat => stat.mtimeMs));
  async function isCurrent() {
    const stat = await fs.stat(brandedPath).catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
    return Boolean(stat && stat.mtimeMs >= latestInput);
  }
  if (await isCurrent()) return brandedPath;

  try {
    await brandElectron(electronPath, brandedPath, iconPath);
  } catch (error) {
    if (!(await isCurrent())) throw error;
  }
  return brandedPath;
}

async function brandElectron(sourcePath, targetPath, iconPath) {
  const { Data, NtExecutable, NtExecutableResource, Resource } = await import("resedit");
  const [binary, iconData] = await Promise.all([fs.readFile(sourcePath), fs.readFile(iconPath)]);
  const executable = NtExecutable.from(binary, { ignoreCert: true });
  const resources = NtExecutableResource.from(executable);
  const iconGroups = Resource.IconGroupEntry.fromEntries(resources.entries);
  if (iconGroups.length === 0) throw new Error("No Windows icon group found in Electron.");
  const icons = Data.IconFile.from(iconData).icons.map(icon => icon.data);
  for (const group of iconGroups) {
    Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icons);
  }
  for (const version of Resource.VersionInfo.fromEntries(resources.entries)) {
    for (const language of version.getAllLanguagesForStringValues()) {
      version.setStringValues(language, {
        FileDescription: "UNFEAL OS",
        ProductName: "UNFEAL OS",
        InternalName: "UNFEAL OS",
        OriginalFilename: "UNFEAL OS.exe"
      });
    }
    version.outputToResourceEntries(resources.entries);
  }
  resources.outputResource(executable);

  const temporaryPath = `${targetPath}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporaryPath, Buffer.from(executable.generate()), { flag: "wx" });
    await fs.rename(temporaryPath, targetPath);
  } finally {
    await fs.rm(temporaryPath, { force: true });
  }
}

if (require.main === module) {
  getElectronPath().then(electronPath => {
    const app = spawn(electronPath, [appPath, ...process.argv.slice(2)], {
      cwd: appPath,
      stdio: "inherit"
    });
    app.on("error", error => {
      console.error("UNFEAL OS could not start:", error);
      process.exitCode = 1;
    });
    app.on("exit", code => { process.exitCode = code ?? 1; });
  }).catch(error => {
    console.error("UNFEAL OS could not start:", error);
    process.exitCode = 1;
  });
}

module.exports = { getElectronPath, brandElectron };
