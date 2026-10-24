import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_SOURCE_BYTES = 200 * 1024;
// Downloaded by scripts/install-tectonic.js on Linux hosts.
const BUNDLED_TECTONIC = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "bin", "tectonic");

function getDefaultExecutable() {
  if (process.env.TECTONIC_BIN) return process.env.TECTONIC_BIN;
  return existsSync(BUNDLED_TECTONIC) ? BUNDLED_TECTONIC : "tectonic";
}

export class LatexCompiler {
  constructor({
    executable = getDefaultExecutable(),
    timeoutMs = Number(process.env.LATEX_COMPILE_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS,
  } = {}) {
    this.executable = executable;
    this.timeoutMs = timeoutMs;
  }

  async compile(source) {
    if (typeof source !== "string" || !source.trim()) {
      const error = new Error("LaTeX source is required.");
      error.statusCode = 400;
      throw error;
    }
    if (Buffer.byteLength(source, "utf8") > MAX_SOURCE_BYTES) {
      const error = new Error("LaTeX source must be smaller than 200 KB.");
      error.statusCode = 413;
      throw error;
    }

    const directory = await mkdtemp(join(tmpdir(), "matchy-latex-"));
    const inputPath = join(directory, "resume.tex");
    const outputPath = join(directory, "resume.pdf");
    try {
      await writeFile(inputPath, normalizeForTectonic(source), "utf8");
      await execFileAsync(this.executable, [
        "--untrusted",
        "--outdir",
        directory,
        inputPath,
      ], { timeout: this.timeoutMs, maxBuffer: 512 * 1024 });
      return await readFile(outputPath);
    } catch (error) {
      const compileError = new Error(error.stderr?.trim() || error.message || "LaTeX compilation failed.");
      compileError.statusCode = error.code === "ETIMEDOUT"
        ? 408
        : error.code === "ENOENT"
          ? 503
          : 400;
      throw compileError;
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

}

function normalizeForTectonic(source) {
  const normalizedSource = source
    .replace(/\r\n?/g, "\n")
    .replace(/^```(?:latex|tex)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .replace(/\\n(?=\s|$)/g, "\n")
    .replace(/\\{2,}(?=[A-Za-z])/g, "\\");

  return normalizedSource.replace(
    /(\\usepackage\s*\[)([^\]]*)(\]\s*\{hyperref\})/gi,
    (_, prefix, options, suffix) => {
      const compatibleOptions = options
        .split(",")
        .map((option) => option.trim())
        .filter((option) => option.toLowerCase() !== "pdftex");
      return `${prefix}${compatibleOptions.join(",")}${suffix}`;
    },
  );
}
