import type { CodeRepo } from "../model/code-repo.ts";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Paths } from "../config.ts";
import { addTrailers, push } from "../infra/git.ts";
import { gh } from "../infra/gh.ts";
import { logger } from "../infra/log.ts";
import { scopedPath } from "../model/code-repo.ts";
import type { Worktree } from "../infra/workspace.ts";

const log = logger("create-pr");

function readSummary(paths: Paths, upstream: string, issueNumber: number): string {
  try {
    const file = scopedPath(path.join(paths.root, "results"), upstream, `${issueNumber}.json`);
    return String((JSON.parse(readFileSync(file, "utf8")) as { summary?: string }).summary ?? "");
  } catch {
    return "";
  }
}

/**
 * Publishes a finished attempt: adds the fabrik trailer, pushes the branch and
 * opens a non-draft pull request. Returns its number.
 *
 * Writes no state — the caller releases the slot into `waiting_for_ci`. A failure
 * throws and cleans nothing up: a pushed branch without a pull request is fine.
 */
export async function createPR(
  paths: Paths,
  repo: CodeRepo,
  issueNumber: number,
  title: string,
  worktree: Worktree,
): Promise<number> {
  const owner = worktree.fork.split("/")[0] ?? worktree.fork;
  await addTrailers(owner, worktree);
  await push(worktree, worktree.branch);

  const summary = readSummary(paths, repo.upstream, issueNumber).trim();
  const body = [
    summary === "" ? "(no summary provided)" : summary,
    "",
    `Closes #${issueNumber}`,
    "",
    `🤖 Opened by **${owner}**, an automated agent.`,
  ].join("\n");

  const out = await gh([
    "pr",
    "create",
    "-R",
    repo.upstream,
    "--base",
    worktree.base,
    "--head",
    `${owner}:${worktree.branch}`,
    "--title",
    title,
    "--body",
    body,
  ]);

  const match = /\/pull\/(\d+)/.exec(out);
  if (match?.[1] === undefined) throw new Error(`could not read PR number from: ${out.trim()}`);

  const pr = Number.parseInt(match[1], 10);
  log.info("pull request opened", { issueNumber, pr });
  return pr;
}
