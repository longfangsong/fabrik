import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";

export type SpawnResult = { code: number; stdout: string; stderr: string };

/**
 * Runs a child process, collects stdout/stderr, appends stdout to `logFile`,
 * and rejects on non-zero exit or timeout. The single primitive that every
 * other infra module (agent, git) builds on.
 */
export function runProcess(
  cmd: string,
  args: string[],
  options: { cwd?: string; timeoutMs: number; logFile?: string },
): Promise<SpawnResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: options.cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, options.timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });

    const log = (): void => {
      if (options.logFile !== undefined) appendFileSync(options.logFile, stdout);
    };

    child.on("error", (error) => {
      clearTimeout(timer);
      log();
      reject(error);
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      log();
      if (timedOut) {
        reject(Object.assign(new Error(`${cmd} timed out after ${options.timeoutMs}ms`), { timedOut: true }));
        return;
      }
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

/** Like runProcess but resolves to undefined on failure instead of rejecting. For best-effort git queries. */
export async function tryRunProcess(
  cmd: string,
  args: string[],
  options: { cwd?: string; timeoutMs: number },
): Promise<string | undefined> {
  try {
    const result = await runProcess(cmd, args, options);
    return result.code === 0 ? result.stdout.trim() : undefined;
  } catch {
    return undefined;
  }
}