import type { CodeRepo } from "../domain/code-repo.ts";
import { rejectionReason } from "../domain/issue.ts";
import { listOpenIssues } from "../infra/github/issues.ts";
import { logger } from "../infra/log.ts";
import type { Factory } from "./factory.ts";

const log = logger("poll");

/** Queues the new issues of every CodeRepo; one that cannot be listed does not hold up the others. */
export async function queueIssues(factory: Factory, repos: readonly CodeRepo[]): Promise<void> {
  for (const repo of repos) {
    try {
      await queueRepoIssues(factory, repo);
    } catch (error) {
      log.error("polling failed for repo", { repo: repo.upstream, error: (error as Error).message });
    }
  }
}

/**
 * Gives every eligible issue that has no Work yet a `queued` one. Never triages,
 * never looks at slots and never touches an existing Work — once a row exists the
 * issue will not come back.
 */
async function queueRepoIssues({ works }: Factory, repo: CodeRepo): Promise<void> {
  for (const issue of await listOpenIssues(repo.upstream, repo.addedAt)) {
    if (works.find(repo.upstream, issue.number) !== undefined) continue;

    const reason = rejectionReason(issue, repo.addedAt);
    if (reason !== undefined) {
      log.info("issue skipped", { repo: repo.upstream, number: issue.number, reason });
      continue;
    }

    works.insert(repo.upstream, issue.number, "queued");
    log.info("issue queued", { repo: repo.upstream, number: issue.number });
  }
}
