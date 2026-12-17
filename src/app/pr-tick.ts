import type { Config, Paths } from "../config.ts";
import { branchName, type Work } from "../model/work.ts";
import type { WorkRepository } from "../infra/sqlite-works.ts";
import { forkName, scopedPath, type CodeRepo } from "../model/code-repo.ts";
import { nextStep, type Via } from "../model/next-step.ts";
import type { Feedback } from "../model/feedback.ts";
import { execute } from "../service/execute.ts";
import { postReplies, runReview } from "../service/review.ts";
import { probePrSituation } from "../service/probe-pr-situation.ts";
import { claimSlot, releaseSlot, type ReleaseTo } from "./slots.ts";
import { transition } from "./transition.ts";
import { deleteBranch, push } from "../infra/git.ts";
import { loadIssueDetail } from "../infra/issues.ts";
import { defaultBranch, type Worktree } from "../infra/workspace.ts";
import { tryRunProcess } from "../infra/spawn.ts";
import { logger } from "../infra/log.ts";
import { launch } from "./in-flight.ts";

const log = logger("pr-tick");

function gitHead(dir: string, args: string[] = ["rev-parse", "HEAD"]): Promise<string | undefined> {
  return tryRunProcess("git", args, { cwd: dir, timeoutMs: 30_000 });
}

/**
 * One tick over every open work (waiting_for_ci + waiting_for_review):
 *   1. Probe the pull request's external reality into a PrSituation.
 *   2. Ask nextStep() what to do (or null = nothing).
 *   3. Interpret the NextStep: plain transition, or via-agent move through a slot.
 */
export async function prTick(
  config: Config,
  paths: Paths,
  works: WorkRepository,
  codeRepos: { get(upstream: string): CodeRepo | undefined },
  botLogin: string,
  inFlight: Set<Promise<void>>,
): Promise<void> {
  for (const work of works.open()) {
    const repo = codeRepos.get(work.upstream);
    if (repo === undefined) continue;

    let situation;
    try {
      const probed = await probePrSituation(paths, repo, work, botLogin);
      if (probed === undefined) continue; // no PR yet — should not happen for open() works, but be safe
      situation = probed;
    } catch (error) {
      log.warn("probe failed, skipping this tick", { pr: work.pr, error: (error as Error).message });
      continue;
    }

    const step = nextStep(work.state, situation);
    if (step === null) continue; // nothing to do right now

    if (step.via === undefined) {
      // Plain transition + state-inherent effects.
      await applyTransition(paths, works, work, repo, step.to as ReleaseTo);
    } else {
      // Via-agent move: claim a slot, run the job, release into `to`.
      if (!claimSlot(paths, config, works, work)) {
        log.info("no free slot", { pr: work.pr, via: step.via.type });
        continue;
      }
      const via = step.via;
      launch(inFlight, () => runViaJob(config, paths, repo, work, works, botLogin, step.to as ReleaseTo, via));
    }
  }
}

/** Applies a plain state transition and performs the effects inherent to the target state. */
async function applyTransition(
  paths: Paths,
  works: WorkRepository,
  work: Work,
  repo: CodeRepo,
  to: ReleaseTo,
): Promise<void> {
  const pr = work.pr;

  if (to === "done") {
    transition(paths, works, work, "done");
    await deleteBranch(scopedPath(paths.work, work.upstream, String(work.issueNumber)), branchName(work.issueNumber));
    log.info("work done, branch deleted", { pr, repo: repo.upstream });
    return;
  }

  if (to === "waiting_for_review") {
    transition(paths, works, work, "waiting_for_review");
    log.info("handed over to review", { pr });
    return;
  }

  // waiting_for_ci (shouldn't normally be reached from prTick, but handle it)
  transition(paths, works, work, "waiting_for_ci");
}

/** Runs a via-agent job (repair or answerFeedback), then releases the slot into `to`. */
async function runViaJob(
  config: Config,
  paths: Paths,
  repo: CodeRepo,
  work: Work,
  works: WorkRepository,
  botLogin: string,
  to: ReleaseTo,
  via: Via,
): Promise<void> {
  const pr = work.pr;
  if (pr === undefined) {
    releaseSlot(paths, works, work, "done");
    return;
  }

  let next: typeof to = to;

  try {
    if (via.type === "repair") {
      next = await runRepair(config, paths, repo, work, botLogin);
    } else {
      next = await runAnswerFeedback(config, paths, repo, work, works, botLogin, via.items);
    }
  } catch (error) {
    log.error("via job failed", { pr, via: via.type, error: (error as Error).message });
    // On failure, fall back to the destination the step intended.
    next = to;
  } finally {
    if (work.state === "editing_pr") releaseSlot(paths, works, work, next);
  }
}

/** CI repair: re-run the agent with a "CI failed" note, push if there are new commits. */
async function runRepair(
  config: Config,
  paths: Paths,
  repo: CodeRepo,
  work: Work,
  botLogin: string,
): Promise<"done" | "waiting_for_ci" | "waiting_for_review"> {
  const branch = branchName(work.issueNumber);
  const worktree: Worktree = {
    dir: scopedPath(paths.work, work.upstream, String(work.issueNumber)),
    branch,
    fork: forkName(repo, botLogin),
    base: await defaultBranch(repo.upstream),
  };

  const issue = await loadIssueDetail(repo.upstream, work.issueNumber);
  const repaired = await execute(paths, config.executeTimeoutMs, repo, work.issueNumber, issue, "", worktree, "CI failed on the pull request.");

  // Repair publishes whatever the worktree gained: commits left over from earlier passes are still worth pushing.
  if (repaired.commits === 0) {
    log.warn("repair produced no commits, dropping the work", { pr: work.pr });
    return "done";
  }

  await push(worktree, branch);
  log.info("repair pushed", { pr: work.pr });
  return "waiting_for_ci";
}

/** Answer review feedback: run the review agent, push new commits, post replies, mark handled. */
async function runAnswerFeedback(
  config: Config,
  paths: Paths,
  repo: CodeRepo,
  work: Work,
  works: WorkRepository,
  botLogin: string,
  items: Feedback[],
): Promise<"done" | "waiting_for_ci" | "waiting_for_review"> {
  const pr = work.pr;
  if (pr === undefined) return "done";

  const dir = scopedPath(paths.work, work.upstream, String(work.issueNumber));
  const branch = branchName(work.issueNumber);
  let next: "waiting_for_ci" | "waiting_for_review" = "waiting_for_review";

  const worktree: Worktree = { dir, branch, fork: forkName(repo, botLogin), base: await defaultBranch(repo.upstream) };

  // Push any unpushed commits from a previous interrupted pass.
  const before = await gitHead(dir);
  const remote = await gitHead(dir, ["rev-parse", `origin/${branch}`]);
  if (before !== undefined && before !== remote) {
    try {
      await push(worktree, branch);
      next = "waiting_for_ci";
      log.info("pushed pending commit", { pr, head: before.slice(0, 7) });
    } catch (error) {
      log.warn("pending push failed", { pr, error: (error as Error).message });
    }
  }

  const issue = await loadIssueDetail(repo.upstream, work.issueNumber);
  const outcome = await runReview(paths, config.executeTimeoutMs, repo, work.issueNumber, pr, issue, items, worktree);
  log.info("review handled", { pr, status: outcome.status, replies: outcome.replies.length });

  // A failed pass must not consume the feedback.
  if (outcome.status !== "done") return next;

  const after = await gitHead(dir);
  if (after !== undefined && after !== before) {
    try {
      await push(worktree, branch);
    } catch (error) {
      log.warn("push failed, feedback will be retried next tick", { pr, error: (error as Error).message });
      return "waiting_for_review"; // don't mark handled; retry next tick
    }
    next = "waiting_for_ci";
  }

  const head = (await gitHead(dir))?.slice(0, 7) ?? "";
  if (outcome.replies.length > 0) {
    const posted = await postReplies(repo, pr, outcome.replies, items, head);
    log.info("replies posted", { pr, posted });
  }

  work.addHandledFeedback(items.map((item) => item.id));
  // Persist here explicitly: do not rely on the later releaseSlot save to carry this change.
  works.save(work);
  return next;
}