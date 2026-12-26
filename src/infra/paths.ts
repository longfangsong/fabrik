import path from "node:path";

/** Runtime filesystem layout, derived from the project root. Not user-configurable. */
export type Paths = {
  root: string;
  db: string;
  logs: string;
  work: string;
  sessions: string;
  results: string;
};

export function loadPaths(root: string): Paths {
  const fabrik = path.join(root, ".fabrik");
  return {
    root: fabrik,
    db: path.join(fabrik, "fabrik.db"),
    logs: path.join(fabrik, "logs"),
    work: path.join(fabrik, "work"),
    sessions: path.join(fabrik, "sessions"),
    results: path.join(fabrik, "results"),
  };
}

/** Path scoped to one CodeRepo, so equal issue/PR numbers in two repos never collide. */
export function scopedPath(base: string, upstream: string, ...rest: string[]): string {
  return path.join(base, ...upstream.split("/"), ...rest);
}

export function worktreeDir(paths: Paths, upstream: string, issueNumber: number): string {
  return scopedPath(paths.work, upstream, String(issueNumber));
}
