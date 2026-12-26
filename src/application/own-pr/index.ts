import type { CodeRepo } from "../../domain/code-repo.ts";
import { afterFailure, nextStep, type NextStep, type Via } from "../../domain/next-step.ts";
import type { ReleaseTo } from "../../domain/slot.ts";
import { branchName, type Work } from "../../domain/work.ts";
import { deleteBranch } from "../../infra/git/git.ts";
import { logger } from "../../infra/log.ts";
import { worktreeDir } from "../../infra/paths.ts";
import { launch, type Factory } from "../factory.ts";
import { claimSlot, releaseSlot } from "../slots.ts";
import { transition } from "../transition.ts";
import { answerFeedback } from "./answer-feedback.ts";
import { probePrSituation } from "./probe.ts";
import { repair } from "./repair.ts";

/**
 * 跟进自有 PR，直到它合并、关闭或被人接手。每一轮对每条未了结的 Work：
 *   1. 探测 PR 此刻的 PrSituation（probe.ts）
 *   2. 问 domain 的 nextStep() 该做什么（null 就是无事可做）
 *   3. 执行：直接转移状态，或占一个 Slot 让执行体开工（repair.ts、answer-feedback.ts）
 */

const log = logger("pr-tick");

export async function followOwnPrs(factory: Factory): Promise<void> {
  for (const work of factory.works.open()) {
    const repo = factory.codeRepos.get(work.upstream);
    const pr = work.pr;
    if (repo === undefined || pr === undefined) continue;

    let step: NextStep | null;
    try {
      step = nextStep(work.state, await probePrSituation(factory, work, pr));
    } catch (error) {
      log.warn("probe failed, skipping this tick", { pr, error: (error as Error).message });
      continue;
    }
    if (step === null) continue;

    if (step.to !== "editing_pr") {
      await move(factory, work, step.to);
      continue;
    }

    const { via } = step;
    if (!claimSlot(factory, work)) {
      log.info("no free slot", { pr, via: via.type });
      continue;
    }
    launch(factory, () => runAgentPass(factory, repo, work, pr, via));
  }
}

/** A plain transition, with the effects inherent to the target state. */
async function move(factory: Factory, work: Work, to: "done" | "waiting_for_review"): Promise<void> {
  transition(factory, work, to);
  if (to === "waiting_for_review") {
    log.info("handed over to review", { pr: work.pr });
    return;
  }

  await deleteBranch(worktreeDir(factory.paths, work.upstream, work.issueNumber), branchName(work.issueNumber));
  log.info("work done, branch deleted", { pr: work.pr, repo: work.upstream });
}

/** Runs one agent pass in the slot already claimed for it, then releases the slot. */
async function runAgentPass(factory: Factory, repo: CodeRepo, work: Work, pr: number, via: Via): Promise<void> {
  let next: ReleaseTo = afterFailure(via);
  try {
    next =
      via.type === "repair"
        ? await repair(factory, repo, work)
        : await answerFeedback(factory, repo, work, pr, via.items);
  } catch (error) {
    log.error("agent pass failed", { pr, via: via.type, error: (error as Error).message });
  } finally {
    releaseSlot(factory, work, next);
  }
}
