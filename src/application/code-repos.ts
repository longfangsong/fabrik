import { validateUpstream } from "../domain/code-repo.ts";
import { clearRepoSessions } from "../infra/agent/session.ts";
import type { Paths } from "../infra/paths.ts";
import type { CodeRepoRepository } from "../infra/persistence/code-repos.ts";

/** Allows the Factory to work on a CodeRepo; only issues opened from now on count. */
export function declareCodeRepo(codeRepos: CodeRepoRepository, upstream: string): void {
  validateUpstream(upstream);
  codeRepos.declare(upstream);
}

/** Forgets a CodeRepo together with its Works and their Sessions. */
export function removeCodeRepo(codeRepos: CodeRepoRepository, paths: Paths, upstream: string): void {
  validateUpstream(upstream);
  codeRepos.remove(upstream);
  clearRepoSessions(paths, upstream);
}
