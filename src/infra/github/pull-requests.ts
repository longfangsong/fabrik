import type { PrState } from "../../domain/pr-situation.ts";
import { logger } from "../log.ts";
import { gh, ghJson } from "./client.ts";

const log = logger("probe");

/** Opens a non-draft pull request and returns its number. `head` is `owner:branch`. */
export async function openPullRequest(
  upstream: string,
  request: { base: string; head: string; title: string; body: string },
): Promise<number> {
  const out = await gh([
    "pr",
    "create",
    "-R",
    upstream,
    "--base",
    request.base,
    "--head",
    request.head,
    "--title",
    request.title,
    "--body",
    request.body,
  ]);

  const match = /\/pull\/(\d+)/.exec(out);
  if (match?.[1] === undefined) throw new Error(`could not read PR number from: ${out.trim()}`);
  return Number.parseInt(match[1], 10);
}

/** The lifecycle state. A failed read is `unknown`, never a guess. */
export async function loadPrState(upstream: string, pr: number): Promise<PrState> {
  try {
    const info = await ghJson<{ state: string }>(["pr", "view", String(pr), "-R", upstream, "--json", "state"]);
    // Translate GitHub's vocabulary into ours at the boundary; anything else is not a state we know.
    if (info.state === "OPEN") return "open";
    if (info.state === "MERGED") return "merged";
    if (info.state === "CLOSED") return "closed";
    log.warn("unexpected pull request state", { pr, state: info.state });
    return "unknown";
  } catch (error) {
    log.warn("could not read the pull request", { pr, error: (error as Error).message.slice(0, 160) });
    return "unknown";
  }
}

/** Logins behind the commits; undefined where GitHub knows no account. Unreadable commits count as none. */
export async function listCommitAuthors(upstream: string, pr: number): Promise<(string | undefined)[]> {
  const commits = await ghJson<{ author: { login: string } | null }[]>(
    ["api", `repos/${upstream}/pulls/${pr}/commits?per_page=100`],
  ).catch(() => []);
  return commits.map((commit) => commit.author?.login);
}
