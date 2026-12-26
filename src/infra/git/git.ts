import { runProcess, tryRunProcess } from "../process.ts";

export function git(args: string[], cwd: string, timeoutMs = 60_000): Promise<string> {
  return new Promise((resolve, reject) => {
    runProcess("git", args, { cwd, timeoutMs })
      .then(({ code, stdout, stderr }) => {
        if (code !== 0) {
          reject(new Error(`git ${args.join(" ")} failed: ${stderr.trim() || `exit ${String(code)}`}`));
          return;
        }
        resolve(stdout);
      })
      .catch(reject);
  });
}

export async function push(dir: string, branch: string): Promise<void> {
  try {
    await git(["push", "--quiet", "--set-upstream", "origin", branch], dir);
  } catch (error) {
    const message = (error as Error).message;
    if (message.includes("without `workflow` scope")) {
      throw new Error(
        "push rejected: the change touches .github/workflows, so the token needs the classic \"workflow\" scope in addition to \"public_repo\".",
      );
    }
    throw error;
  }
}

/** Committer date of the worktree HEAD: the anchor every CI window is measured from. */
export function headCommittedAt(dir: string): Promise<string | undefined> {
  return tryRunProcess("git", ["log", "-1", "--format=%cI"], { cwd: dir, timeoutMs: 30_000 });
}

export async function deleteBranch(dir: string, branch: string): Promise<void> {
  await tryRunProcess("git", ["push", "--quiet", "origin", "--delete", branch], { cwd: dir, timeoutMs: 60_000 });
}

/** Commit a revision points at; undefined when it cannot be read. */
export function revision(dir: string, rev: string): Promise<string | undefined> {
  return tryRunProcess("git", ["rev-parse", rev], { cwd: dir, timeoutMs: 30_000 });
}

/** Number of commits on the current branch ahead of the upstream base. */
export async function commitCount(dir: string, base: string): Promise<number> {
  const out = await tryRunProcess("git", ["rev-list", "--count", `upstream/${base}..HEAD`], { cwd: dir, timeoutMs: 30_000 });
  return Number.parseInt(out ?? "", 10) || 0;
}
