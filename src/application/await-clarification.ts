import { staleReason } from "../domain/issue.ts";
import type { Work } from "../domain/work.ts";
import { listIssueComments, loadIssueAuthor, loadIssueProgress } from "../infra/github/issues.ts";
import { logger } from "../infra/log.ts";
import type { Factory } from "./factory.ts";
import { transition } from "./transition.ts";

const log = logger("need-clarify-tick");

/**
 * Looks at every Work in need_clarify:
 *   - If the issue is no longer ours to do, drop it into done.
 *   - If the issue author has answered the last Clarification request, requeue it so
 *     the next pick-up re-triages with the author's Clarification in the issue comments.
 */
export async function awaitClarifications(factory: Factory): Promise<void> {
  for (const work of factory.works.byState("need_clarify")) {
    if (factory.codeRepos.get(work.upstream) === undefined) {
      transition(factory, work, "done");
      continue;
    }

    const about = { repo: work.upstream, number: work.issueNumber };
    const stale = staleReason(await loadIssueProgress(work.upstream, work.issueNumber));
    if (stale !== undefined) {
      log.info("need_clarify dropped", { ...about, reason: stale });
      transition(factory, work, "done");
      continue;
    }

    try {
      if (!(await isAnswered(work))) continue;
      transition(factory, work, "queued");
      log.info("clarification received, requeued", about);
    } catch (error) {
      log.warn("clarify check failed", { ...about, error: (error as Error).message.slice(0, 200) });
    }
  }
}

async function isAnswered(work: Work): Promise<boolean> {
  const author = await loadIssueAuthor(work.upstream, work.issueNumber);
  return work.hasNewClarification(await listIssueComments(work.upstream, work.issueNumber), author);
}
