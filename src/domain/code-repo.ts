/** CodeRepo：Factory 被允许动手的仓库。目前只登记自己的仓库。 */
export type CodeRepo = {
  upstream: string;
  addedAt?: string;
};

/** Refuses a name that cannot be an Upstream. */
export function validateUpstream(upstream: string): void {
  if (!/^[^/\s]+\/[^/\s]+$/.test(upstream)) throw new Error(`"${upstream}" must look like owner/name`);
}

/** The Fork the Factory account holds of a CodeRepo. */
export function forkName(repo: CodeRepo, botLogin: string): string {
  return `${botLogin}/${repo.upstream.split("/")[1] ?? ""}`;
}

/** Why the Factory cannot work on an Upstream; undefined means it can. */
export function unusableReason(facts: { archived: boolean; allowsForking: boolean }): string | undefined {
  if (facts.archived) return "upstream is archived";
  if (!facts.allowsForking) return "forking is disabled on upstream";
  return undefined;
}
