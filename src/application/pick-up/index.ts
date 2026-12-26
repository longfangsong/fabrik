import type { CodeRepo } from "../../domain/code-repo.ts";
import { staleReason } from "../../domain/issue.ts";
import type { ReleaseTo } from "../../domain/slot.ts";
import type { Work } from "../../domain/work.ts";
import { loadIssueProgress } from "../../infra/github/issues.ts";
import { logger } from "../../infra/log.ts";
import { launch, type Factory } from "../factory.ts";
import { claimNext, releaseSlot } from "../slots.ts";
import { clarify } from "./clarify.ts";
import { fix } from "./fix.ts";
import { loadRepoContext } from "./repo-context.ts";
import { triage } from "./triage.ts";

/**
 * 从 Queue 里取出 Work 并决定它的去向。
 *
 * - triage.ts        接还是不接
 * - clarify.ts       need-clarify：向作者追问，或触底放弃
 * - fix.ts           take：动手并开 PR
 * - repo-context.ts  Triage 与执行体看到的仓库文档
 */

const log = logger("pick-up");

/** Claims queued works down the queue and starts one pick-up per claimed work. */
export async function pickUpQueued(factory: Factory): Promise<void> {
  const contexts = new Map<string, string>();

  for (const work of claimNext(factory)) {
    const repo = factory.codeRepos.get(work.upstream);
    if (repo === undefined) {
      releaseSlot(factory, work, "done");
      continue;
    }
    launch(factory, () => pickUp(factory, repo, work, contexts));
  }
}

async function pickUp(factory: Factory, repo: CodeRepo, work: Work, contexts: Map<string, string>): Promise<void> {
  let next: ReleaseTo = "done";
  try {
    next = await dispose(factory, repo, work, contexts);
  } catch (error) {
    log.error("dequeue failed", { number: work.issueNumber, error: (error as Error).message });
  } finally {
    releaseSlot(factory, work, next);
  }
}

/** Takes one claimed work through staleness, Triage and its lane; returns where its slot goes. */
async function dispose(
  factory: Factory,
  repo: CodeRepo,
  work: Work,
  contexts: Map<string, string>,
): Promise<ReleaseTo> {
  const stale = staleReason(await loadIssueProgress(work.upstream, work.issueNumber));
  if (stale !== undefined) {
    log.info("dropped at dequeue", { repo: work.upstream, number: work.issueNumber, reason: stale });
    return "done";
  }

  let context = contexts.get(work.upstream);
  if (context === undefined) {
    context = await loadRepoContext(work.upstream);
    contexts.set(work.upstream, context);
  }

  const verdict = await triage(factory, work, context);
  switch (verdict.lane) {
    case "leave":
      return "done";
    case "need-clarify":
      return clarify(factory, work, verdict);
    case "take":
      return fix(factory, repo, work, context);
  }
}
