import { commentOnIssue } from "../infra/github/issues.ts";
import { logger } from "../infra/log.ts";
import type { Factory } from "./factory.ts";
import { transition } from "./transition.ts";

const log = logger("recover");

/** 启动时恢复被中断的 Work：重启后没有进行中的进程，遗留状态必须收敛。 */
export async function recoverInterrupted(factory: Factory): Promise<void> {
  for (const work of factory.works.byState("editing_pr")) {
    const about = { number: work.issueNumber, repo: work.upstream };
    const next = work.afterInterruption;
    transition(factory, work, next);
    if (next === "queued") {
      log.warn("interrupted before a pull request, requeued", about);
      continue;
    }

    if (factory.codeRepos.get(work.upstream) !== undefined) {
      try {
        await commentOnIssue(work.upstream, work.issueNumber, "Interrupted by a restart; dropping this attempt.");
      } catch (error) {
        log.warn("issue comment failed", { number: work.issueNumber, error: (error as Error).message.slice(0, 160) });
      }
    }
    log.warn("interrupted work abandoned", about);
  }
}
