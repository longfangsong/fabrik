import { rm } from "node:fs/promises";
import { currentToken } from "../github/client.ts";
import type { Paths } from "../paths.ts";
import { git } from "./git.ts";

/** A checkout of `fork` on `branch`, whose pull request goes to `base`. */
export type Worktree = { dir: string; branch: string; fork: string; base: string };

const TIMEOUT_MS = 120_000;

function authUrl(fullName: string): string {
  return `https://x-access-token:${currentToken()}@github.com/${fullName}.git`;
}

/** Clones the fork afresh, replacing whatever was in `dir`, with the branch at the newest upstream base. */
export async function createWorktree(paths: Paths, worktree: Worktree, upstream: string, committer: string): Promise<void> {
  const { dir, branch, fork, base } = worktree;
  await rm(dir, { recursive: true, force: true });

  await git(["clone", "--quiet", authUrl(fork), dir], paths.work, TIMEOUT_MS);
  await git(["config", "user.name", committer], dir, TIMEOUT_MS);
  await git(["config", "user.email", `${committer}@users.noreply.github.com`], dir, TIMEOUT_MS);
  await git(["remote", "add", "upstream", `https://github.com/${upstream}.git`], dir, TIMEOUT_MS);
  await git(["fetch", "--quiet", "upstream", base], dir, TIMEOUT_MS);
  await git(["checkout", "--quiet", "-B", branch, "FETCH_HEAD"], dir, TIMEOUT_MS);
}
