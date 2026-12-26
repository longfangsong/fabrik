import { readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { scopedPath, type Paths } from "../paths.ts";

/** Deterministic storage location for the Session of one Work. */
function sessionDir(paths: Paths, upstream: string, issueNumber: number): string {
  return scopedPath(paths.sessions, upstream, String(issueNumber));
}

function sessionId(issueNumber: number): string {
  return `fabrik-issue-${issueNumber}`;
}

/** pi arguments that continue the Session of one Work (creating it when absent). */
export function sessionArgs(paths: Paths, upstream: string, issueNumber: number): string[] {
  return ["--session-dir", sessionDir(paths, upstream, issueNumber), "--session-id", sessionId(issueNumber)];
}

/**
 * A Session is usable when its directory holds a readable pi session file for this Work,
 * created in this worktree. Anything else (missing, unreadable, wrong header, wrong cwd)
 * means it is unavailable and the next round degrades to a fresh one.
 */
export function sessionAvailable(paths: Paths, upstream: string, issueNumber: number, cwd: string): boolean {
  const dir = sessionDir(paths, upstream, issueNumber);
  let files: string[];
  try {
    files = readdirSync(dir).filter((file) => file.endsWith(".jsonl"));
  } catch {
    return false;
  }

  const resolvedCwd = path.resolve(cwd);
  for (const file of files) {
    try {
      const firstLine = readFileSync(path.join(dir, file), "utf8").split("\n", 1)[0] ?? "";
      const header = JSON.parse(firstLine) as { type?: unknown; id?: unknown; cwd?: unknown };
      if (header.type !== "session" || header.id !== sessionId(issueNumber)) continue;
      if (typeof header.cwd !== "string" || path.resolve(header.cwd) !== resolvedCwd) continue;
      return true;
    } catch {
      /* a corrupt file is just another unavailable session */
    }
  }
  return false;
}

/** Ends a Session: its storage is removed and not retained. */
export function clearSession(paths: Paths, upstream: string, issueNumber: number): void {
  rmSync(sessionDir(paths, upstream, issueNumber), { recursive: true, force: true });
}

/** Ends every Session of one CodeRepo. */
export function clearRepoSessions(paths: Paths, upstream: string): void {
  rmSync(scopedPath(paths.sessions, upstream), { recursive: true, force: true });
}
