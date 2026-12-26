import type { Attempt } from "../domain/attempt.ts";
import type { IssueDetail } from "../domain/issue.ts";
import type { Work } from "../domain/work.ts";
import { runAgent } from "../infra/agent/pi.ts";
import { clearResult, workResultFile } from "../infra/agent/result-file.ts";
import { clearSession, sessionArgs, sessionAvailable } from "../infra/agent/session.ts";
import { commitCount } from "../infra/git/git.ts";
import type { Worktree } from "../infra/git/worktree.ts";
import { logger } from "../infra/log.ts";
import { scopedPath } from "../infra/paths.ts";
import type { Factory } from "./factory.ts";
import { renderIssue } from "./issue-prompt.ts";

const log = logger("execute");

const RULES = `Rules:
- Read the surrounding code before changing anything. Follow existing style.
- Make the smallest change that fully satisfies the issue.
- Commit as you go with messages that reference the issue number.
- Never push, never force-push, never rebase, never switch branches.`;

const RESULT_SPEC = `When you finish, write this round's result to the result JSON file as:
{"status":"done","summary":"what you changed"}`;

const SYSTEM = `You are fixing a GitHub issue in a checked-out repository.

${RULES}

${RESULT_SPEC}`;

/** What a round knows beyond the issue: the repository's documentation, and what went wrong if this is a repair. */
export type Briefing = { context?: string; repairNote?: string };

/** The first round, or one whose Session is unavailable: the prompt carries the full picture. */
function buildFullPrompt(work: Work, detail: IssueDetail, briefing: Briefing, resultPath: string): string {
  const parts = [
    SYSTEM,
    "",
    `CodeRepo: ${work.upstream}`,
    `Result file: ${resultPath}`,
    "",
    briefing.context ?? "",
    "",
    renderIssue(work.issueNumber, detail),
  ];
  if (briefing.repairNote !== undefined) parts.push("", "## Previous attempt failed", briefing.repairNote);
  return parts.join("\n");
}

/** Incremental round: the Session already holds the repo, the issue and earlier turns. */
function buildIncrementalPrompt(briefing: Briefing, resultPath: string): string {
  return [
    briefing.repairNote ?? "Continue working on this issue.",
    "",
    `Result file: ${resultPath}`,
    "",
    RULES,
    "",
    RESULT_SPEC,
  ].join("\n");
}

/**
 * One agent pass over the issue. One attempt per call: retrying a red pull request
 * belongs to the main loop, which has no round cap.
 */
export async function execute(
  { config, paths }: Factory,
  work: Work,
  detail: IssueDetail,
  worktree: Worktree,
  briefing: Briefing,
): Promise<Attempt> {
  const { upstream, issueNumber: number } = work;
  const resultPath = workResultFile(paths, upstream, number);
  clearResult(resultPath);
  const logFile = scopedPath(paths.logs, upstream, `exec-${number}.jsonl`);

  const continuing = sessionAvailable(paths, upstream, number, worktree.dir);
  if (!continuing) clearSession(paths, upstream, number);
  const prompt = continuing
    ? buildIncrementalPrompt(briefing, resultPath)
    : buildFullPrompt(work, detail, briefing, resultPath);
  log.info("executing", { number, repair: briefing.repairNote !== undefined, session: continuing });

  let completed = false;
  try {
    await runAgent(prompt, worktree.dir, logFile, config.executeTimeoutMs, sessionArgs(paths, upstream, number));
    completed = true;
  } catch (error) {
    log.warn("execution failed", { number, error: (error as Error).message });
  }

  const commits = await commitCount(worktree.dir, worktree.base);
  log.info("attempt finished", { number, completed, commits });
  return { completed, commits };
}
