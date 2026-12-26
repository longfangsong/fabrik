import type { Config } from "../infra/config.ts";
import type { Paths } from "../infra/paths.ts";
import type { CodeRepoRepository } from "../infra/persistence/code-repos.ts";
import type { WorkRepository } from "../infra/persistence/works.ts";

/** Factory：所有用例共享的运行上下文——它的配置、记录、身份，以及正在进行的工作。 */
export type Factory = {
  readonly config: Config;
  readonly paths: Paths;
  readonly works: WorkRepository;
  readonly codeRepos: CodeRepoRepository;
  readonly botLogin: string;
  readonly inFlight: Set<Promise<void>>;
};

/** Starts a task without waiting for it, and tracks it so shutdown can. */
export function launch(factory: Factory, task: () => Promise<void>): void {
  const promise = task().finally(() => factory.inFlight.delete(promise));
  factory.inFlight.add(promise);
}
