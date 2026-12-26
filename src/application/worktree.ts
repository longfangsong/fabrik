import { forkName, type CodeRepo } from "../domain/code-repo.ts";
import { branchName, type Work } from "../domain/work.ts";
import { createWorktree, type Worktree } from "../infra/git/worktree.ts";
import { defaultBranch, ensureFork } from "../infra/github/repos.ts";
import { logger } from "../infra/log.ts";
import { worktreeDir } from "../infra/paths.ts";
import type { Factory } from "./factory.ts";

const log = logger("workspace");

/** Where the worktree of a Work is and what it tracks. Base is looked up each time, since Upstream may change it. */
export async function locateWorktree(factory: Factory, repo: CodeRepo, work: Work): Promise<Worktree> {
  return {
    dir: worktreeDir(factory.paths, work.upstream, work.issueNumber),
    branch: branchName(work.issueNumber),
    fork: forkName(repo, factory.botLogin),
    base: await defaultBranch(work.upstream),
  };
}

/** A fresh worktree for a Work, on a branch of our Fork that starts at the newest Base. */
export async function prepareWorktree(factory: Factory, repo: CodeRepo, work: Work): Promise<Worktree> {
  await ensureFork(work.upstream, forkName(repo, factory.botLogin));
  const worktree = await locateWorktree(factory, repo, work);
  await createWorktree(factory.paths, worktree, work.upstream, factory.botLogin);
  log.info("worktree ready", { number: work.issueNumber, ...worktree });
  return worktree;
}
