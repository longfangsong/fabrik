import { deservesPush } from "../../domain/attempt.ts";
import type { CodeRepo } from "../../domain/code-repo.ts";
import type { Work } from "../../domain/work.ts";
import { push } from "../../infra/git/git.ts";
import { loadIssueDetail } from "../../infra/github/issues.ts";
import { logger } from "../../infra/log.ts";
import { execute } from "../execute.ts";
import type { Factory } from "../factory.ts";
import { locateWorktree } from "../worktree.ts";

const log = logger("pr-tick");

/** Has the agent repair red CI and pushes the outcome; returns where the slot goes. */
export async function repair(factory: Factory, repo: CodeRepo, work: Work): Promise<"done" | "waiting_for_ci"> {
  const worktree = await locateWorktree(factory, repo, work);
  const detail = await loadIssueDetail(work.upstream, work.issueNumber);
  const attempt = await execute(factory, work, detail, worktree, { repairNote: "CI failed on the pull request." });

  if (!deservesPush(attempt)) {
    log.warn("repair produced no commits, dropping the work", { pr: work.pr });
    return "done";
  }

  await push(worktree.dir, worktree.branch);
  log.info("repair pushed", { pr: work.pr });
  return "waiting_for_ci";
}
