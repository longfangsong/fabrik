import { pendingFeedback } from "../../domain/feedback.ts";
import { takenOverBy, type CiState, type PrSituation } from "../../domain/pr-situation.ts";
import { branchName, type Work } from "../../domain/work.ts";
import { headCommittedAt } from "../../infra/git/git.ts";
import { latestRun } from "../../infra/github/ci.ts";
import { fetchFeedback } from "../../infra/github/feedback.ts";
import { listCommitAuthors, loadPrState } from "../../infra/github/pull-requests.ts";
import { logger } from "../../infra/log.ts";
import { worktreeDir } from "../../infra/paths.ts";
import type { Factory } from "../factory.ts";

const log = logger("probe");

/**
 * Probes the whole external reality of one work's own pull request in a single pass.
 * Read-only — it changes no state and marks nothing handled; what happens next is for
 * nextStep() to decide.
 */
export async function probePrSituation(factory: Factory, work: Work, pr: number): Promise<PrSituation> {
  const [state, ci, feedback, commitAuthors] = await Promise.all([
    loadPrState(work.upstream, pr),
    probeCi(factory, work, pr),
    fetchFeedback(work.upstream, pr),
    listCommitAuthors(work.upstream, pr),
  ]);

  const by = takenOverBy(state, commitAuthors, factory.botLogin);
  if (by !== undefined) log.info("human took over", { pr, by });

  return {
    pr,
    state,
    ci,
    takenOver: by !== undefined,
    pendingFeedback: pendingFeedback(feedback, work.handledFeedbackIds, factory.botLogin),
  };
}

/** The CI window is anchored at the worktree HEAD's committer date. No readable HEAD means no probe; we throw rather than model it. */
async function probeCi({ paths }: Factory, work: Work, pr: number): Promise<CiState> {
  const dir = worktreeDir(paths, work.upstream, work.issueNumber);
  const committedAt = await headCommittedAt(dir);
  if (committedAt === undefined) throw new Error(`worktree HEAD is unreadable at ${dir}`);

  const run = await latestRun(work.upstream, branchName(work.issueNumber), committedAt);
  log.info("ci probed", { pr, state: run.state, detail: run.detail });
  return run.state;
}
