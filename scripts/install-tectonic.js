// Downloads a static Tectonic build into bin/ so Linux hosts (such as Render) can compile resume previews.
// It runs after `npm install`. It does nothing on other platforms, when bin/tectonic already exists,
// or when TECTONIC_SKIP_DOWNLOAD=true. Use Homebrew or TECTONIC_BIN on a Mac.
import { execFile } from "node:child_process";
import { access, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const VERSION = "0.17.0";
const TARGETS = { x64: "x86_64-unknown-linux-musl", arm64: "aarch64-unknown-linux-musl" };

const binDirectory = join(dirname(fileURLToPath(import.meta.url)), "..", "bin");
const binaryPath = join(binDirectory, "tectonic");

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function install() {
  if (process.platform !== "linux" || process.env.TECTONIC_SKIP_DOWNLOAD === "true") return;
  if (await exists(binaryPath)) return;

  const target = TARGETS[process.arch];
  if (!target) {
    console.warn(`Tectonic: no prebuilt binary for linux/${process.arch}. Install it yourself and set TECTONIC_BIN.`);
    return;
  }

  const url = `https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40${VERSION}/tectonic-${VERSION}-${target}.tar.gz`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Tectonic download failed with ${response.status}: ${url}`);

  await mkdir(binDirectory, { recursive: true });
  const archivePath = join(binDirectory, "tectonic.tar.gz");
  await writeFile(archivePath, Buffer.from(await response.arrayBuffer()));
  try {
    await execFileAsync("tar", ["-xzf", archivePath, "-C", binDirectory]);
  } finally {
    await rm(archivePath, { force: true });
  }
  const { stdout } = await execFileAsync(binaryPath, ["--version"]);
  console.log(`Tectonic: installed ${stdout.trim()} at ${binaryPath}`);
}

install().catch((error) => {
  console.error("Tectonic:", error.message);
  process.exit(1);
});
