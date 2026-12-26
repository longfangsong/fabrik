import { deservesPullRequest } from "../../domain/attempt.ts";
import type { CodeRepo } from "../../domain/code-repo.ts";
import type { Work } from "../../domain/work.ts";
import { readResult, workResultFile } from "../../infra/agent/result-file.ts";
import { push } from "../../infra/git/git.ts";
import type { Worktree } from "../../infra/git/worktree.ts";
import { loadIssueDetail } from "../../infra/github/issues.ts";
import { openPullRequest } from "../../infra/github/pull-requests.ts";
import { logger } from "../../infra/log.ts";
import { execute } from "../execute.ts";
import type { Factory } from "../factory.ts";
import { prepareWorktree } from "../worktree.ts";

const log = logger("create-pr");

/** Lets the agent work on a taken issue and publishes what deserves it; returns where the slot goes. */
export async function fix(
  factory: Factory,
  repo: CodeRepo,
  work: Work,
  context: string,
): Promise<"done" | "waiting_for_ci"> {
  const worktree = await prepareWorktree(factory, repo, work);
  const detail = await loadIssueDetail(work.upstream, work.issueNumber);
  const attempt = await execute(factory, work, detail, worktree, { context });

  if (!deservesPullRequest(attempt)) {
    log.info("stuck, nothing published", { number: work.issueNumber });
    return "done";
  }

  work.pr = await publish(factory, work, detail.title, worktree);
  return "waiting_for_ci";
}

/**
 * Pushes the branch and opens the pull request. A failure throws and cleans
 * nothing up: a pushed branch without a pull request is fine.
 */
async function publish(factory: Factory, work: Work, title: string, worktree: Worktree): Promise<number> {
  await push(worktree.dir, worktree.branch);

  const result = readResult(workResultFile(factory.paths, work.upstream, work.issueNumber));
  const summary = String(result?.summary ?? "").trim();
  const body = [
    summary === "" ? "(no summary provided)" : summary,
    "",
    `Closes #${work.issueNumber}`,
    "",
    `🤖 Opened by **${factory.botLogin}**, an automated agent.`,
  ].join("\n");

  const pr = await openPullRequest(work.upstream, {
    base: worktree.base,
    head: `${factory.botLogin}:${worktree.branch}`,
    title,
    body,
  });
  log.info("pull request opened", { issueNumber: work.issueNumber, pr });
  return pr;
}
