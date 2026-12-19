import { readFile } from "node:fs/promises";
import path from "node:path";

export type Paths = {
  root: string;
  db: string;
  logs: string;
  work: string;
  sessions: string;
};

export type Config = {
  pollIntervalMs: number;
  /** Concurrent works allowed inside one CodeRepo. */
  maxPerRepo: number;
  /** Concurrent works allowed across the whole Factory. */
  maxGlobal: number;
  executeTimeoutMs: number;
  triageTimeoutMs: number;
};

/** Runtime filesystem layout, derived from the project root. Not user-configurable; passed explicitly where needed. */
export function loadPaths(root: string): Paths {
  const fabrik = path.join(root, ".fabrik");
  return {
    root: fabrik,
    db: path.join(fabrik, "fabrik.db"),
    logs: path.join(fabrik, "logs"),
    work: path.join(fabrik, "work"),
    sessions: path.join(fabrik, "sessions"),
  };
}

const MIN_POLL_MS = 10_000;

function fail(message: string): never {
  throw new Error(`config: ${message}`);
}

function parseInterval(raw: Record<string, unknown>, key: string, fallback: number): number {
  const value = raw[key] ?? fallback;
  if (typeof value !== "number" || !Number.isFinite(value)) fail(`${key} must be a number`);
  if (value < MIN_POLL_MS) fail(`${key} must be at least ${MIN_POLL_MS}`);
  return value;
}

/**
 * Reads user configuration from the first available location:
 *   1. $FABRIK_CONFIG (explicit file path)
 *   2. .fabrik/config.json (persists with the state volume in Docker)
 *   3. config.json in the project root (handy for local development / bind mounts)
 * If none exists, all settings fall back to their built-in defaults.
 */
async function readUserConfig(root: string): Promise<Record<string, unknown>> {
  const explicit = process.env.FABRIK_CONFIG;
  const candidates: { file: string; required: boolean }[] = [];
  if (explicit !== undefined && explicit !== "") {
    candidates.push({ file: path.resolve(explicit), required: true });
  }
  candidates.push({ file: path.join(root, ".fabrik", "config.json"), required: false });
  candidates.push({ file: path.join(root, "config.json"), required: false });

  for (const { file, required } of candidates) {
    try {
      return JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        if (required) fail(`config file not found: ${file}`);
        continue;
      }
      throw error;
    }
  }
  return {};
}

export async function loadConfig(root: string): Promise<Config> {
  const raw = await readUserConfig(root);

  const maxPerRepoRaw = raw["maxPerRepo"] ?? 1;
  if (typeof maxPerRepoRaw !== "number" || !Number.isInteger(maxPerRepoRaw) || maxPerRepoRaw < 1)
    fail("maxPerRepo must be an integer >= 1");

  const maxGlobalRaw = raw["maxGlobal"] ?? 3;
  if (typeof maxGlobalRaw !== "number" || !Number.isInteger(maxGlobalRaw) || maxGlobalRaw < 1)
    fail("maxGlobal must be an integer >= 1");

  const executeTimeoutRaw = raw["executeTimeoutMs"] ?? 1_800_000;
  if (typeof executeTimeoutRaw !== "number" || executeTimeoutRaw < 1000) fail("executeTimeoutMs must be a number >= 1000");

  const triageTimeoutRaw = raw["triageTimeoutMs"] ?? 180_000;
  if (typeof triageTimeoutRaw !== "number" || triageTimeoutRaw < 1000) fail("triageTimeoutMs must be a number >= 1000");

  return {
    pollIntervalMs: parseInterval(raw, "pollIntervalMs", 180_000),
    maxPerRepo: maxPerRepoRaw,
    maxGlobal: maxGlobalRaw,
    executeTimeoutMs: executeTimeoutRaw,
    triageTimeoutMs: triageTimeoutRaw,
  };
}
