import { unusableReason, type CodeRepo } from "../domain/code-repo.ts";
import type { Config } from "../infra/config.ts";
import { configureGh } from "../infra/github/client.ts";
import { currentLogin, loadRepoFacts } from "../infra/github/repos.ts";
import { configureLogs, logger } from "../infra/log.ts";
import type { Paths } from "../infra/paths.ts";
import type { CodeRepoRepository } from "../infra/persistence/code-repos.ts";
import type { WorkRepository } from "../infra/persistence/works.ts";
import { sleep } from "../infra/sleep.ts";
import { awaitClarifications } from "./await-clarification.ts";
import type { Factory } from "./factory.ts";
import { followOwnPrs } from "./own-pr/index.ts";
import { pickUpQueued } from "./pick-up/index.ts";
import { queueIssues } from "./queue-issues.ts";
import { recoverInterrupted } from "./recover.ts";

/**
 * 应用层入口：启动 Factory 并跑主循环。领域规则在 domain/，外部机制在 infra/，这里只编排。
 *
 * 每一轮依次：
 * - queue-issues.ts         把新 issue 收进 Queue
 * - await-clarification.ts  等到 Clarification 的 Work 重新入队
 * - pick-up/                从 Queue 取 Work：Triage，然后追问或动手开 PR
 * - own-pr/                 跟进自有 PR：修 CI、回应 Feedback、收尾
 *
 * 各用例共用：factory.ts（上下文）、slots.ts 与 transition.ts（状态变更）、
 * execute.ts（执行体的一次开工）、worktree.ts、issue-prompt.ts。
 * 启动时先由 recover.ts 收敛被中断的 Work；code-repos.ts 是 `repo add/rm` 的用例。
 */

const log = logger("main");

export type Startup = {
  config: Config;
  paths: Paths;
  works: WorkRepository;
  codeRepos: CodeRepoRepository;
  token: string | undefined;
  /** Only work on this CodeRepo. */
  repoFilter: string | undefined;
};

/** Runs the Factory until SIGINT or SIGTERM, then waits for the work in flight. */
export async function runFactory({ config, paths, works, codeRepos, token, repoFilter }: Startup): Promise<void> {
  const declared = declaredRepos(codeRepos, repoFilter);

  configureLogs(paths.logs);
  if (token === undefined || token === "") {
    throw new Error("TOKEN is not set; start with `node --env-file=.fabrik/.env src/main.ts` and a TOKEN= line in that file");
  }
  configureGh(token);

  const signal = shutdownSignal();

  const botLogin = await currentLogin();
  log.info("acting as", { botLogin });
  const factory: Factory = { config, paths, works, codeRepos, botLogin, inFlight: new Set() };

  const repos = await usableRepos(declared);
  await recoverInterrupted(factory);
  log.info("started", { repos: repos.map((repo) => repo.upstream), db: paths.db });

  try {
    while (!signal.aborted) {
      await queueIssues(factory, repos);
      await awaitClarifications(factory);
      await pickUpQueued(factory);
      await followOwnPrs(factory);
      await sleep(config.pollIntervalMs, signal);
    }
  } finally {
    if (factory.inFlight.size > 0) {
      log.info("waiting for in-flight work", { count: factory.inFlight.size });
      await Promise.allSettled([...factory.inFlight]);
    }
    log.info("stopped");
  }
}

function declaredRepos(codeRepos: CodeRepoRepository, repoFilter: string | undefined): CodeRepo[] {
  const repos = codeRepos.list().filter((repo) => repoFilter === undefined || repo.upstream === repoFilter);
  if (repos.length > 0) return repos;
  throw new Error(
    repoFilter === undefined ? "no code repo declared; use `repo add owner/name`" : `repo ${repoFilter} is not declared`,
  );
}

function shutdownSignal(): AbortSignal {
  const abort = new AbortController();
  const stop = (): void => {
    log.info("shutdown requested");
    abort.abort();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  return abort.signal;
}

async function usableRepos(declared: CodeRepo[]): Promise<CodeRepo[]> {
  const usable: CodeRepo[] = [];
  for (const repo of declared) {
    const reason = await loadRepoFacts(repo.upstream).then(
      unusableReason,
      (error: unknown) => `cannot read upstream: ${(error as Error).message}`,
    );
    if (reason === undefined) usable.push(repo);
    else log.error("repo unusable, not polling", { repo: repo.upstream, reason });
  }
  if (usable.length === 0) throw new Error("no usable repo after probing");
  return usable;
}
