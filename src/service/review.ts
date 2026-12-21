import type { CodeRepo } from "../model/code-repo.ts";
import { scopedPath } from "../model/code-repo.ts";
import type { Feedback } from "../model/feedback.ts";
import { renderIssue, type IssueDetail } from "../model/issue.ts";
import { appendFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { extractJson, runAgent } from "../infra/agent.ts";
import { clearSession, sessionArgs, sessionAvailable } from "../infra/session.ts";
import type { Paths } from "../config.ts";
import { gh } from "../infra/gh.ts";
import type { Worktree } from "../infra/workspace.ts";
import { logger } from "../infra/log.ts";

const log = logger("review");

const RULES = `Rules:
- Address every point that asks for a code change; make the change, do not just describe it.
- Commit with a message referencing what you changed. Never push, never force-push, never rebase.
- For each point write one short reply. Use the literal token {{commit}} wherever you refer to your fix commit.`;

const RESULT_SPEC = `When you finish, write this round's result to the result JSON file as:
{"status":"done","summary":"what you changed","replies":[{"id":<comment id>,"body":"reply text"}]}
or
{"status":"stuck","summary":"what you tried","stuckReason":"what blocked you","replies":[]}`;

const SYSTEM = `You are responding to review feedback on a pull request you opened.

${RULES}

${RESULT_SPEC}`;

function renderFeedback(feedback: Feedback[]): string {
  return feedback
    .map((item, index) => {
      const where = item.kind === "review" ? `review, ${item.reviewState ?? "?"}` : item.kind;
      return `--- feedback ${index + 1} (${where}) id=${item.id}\n${item.body.trim() || "(no text)"}`;
    })
    .join("\n\n");
}

/** Degraded round: the Session is unavailable, so the prompt carries the full picture. */
function buildFullPrompt(
  repo: CodeRepo,
  number: number,
  pr: number,
  detail: IssueDetail,
  feedback: Feedback[],
  worktree: Worktree,
  resultPath: string,
): string {
  return [
    SYSTEM,
    "",
    `CodeRepo: ${repo.upstream}`,
    `Pull request: #${pr}`,
    `Branch: ${worktree.branch} (base ${worktree.base})`,
    `Result file: ${resultPath}`,
    "",
    "## Issue",
    renderIssue(number, detail),
    "",
    "## New feedback",
    renderFeedback(feedback),
  ].join("\n");
}

/** Incremental round: the Session already holds the issue, the pull request and earlier feedback. */
function buildIncrementalPrompt(feedback: Feedback[], resultPath: string): string {
  return [
    "Respond to the new feedback below.",
    "",
    "## New feedback",
    renderFeedback(feedback),
    "",
    `Result file: ${resultPath}`,
    "",
    RULES,
    "",
    RESULT_SPEC,
  ].join("\n");
}

export type ReviewOutcome = { status: "done" | "stuck"; summary: string; replies: { id: number; body: string }[] };

export async function runReview(
  paths: Paths,
  executeTimeoutMs: number,
  repo: CodeRepo,
  number: number,
  pr: number,
  detail: IssueDetail,
  feedback: Feedback[],
  worktree: Worktree,
): Promise<ReviewOutcome> {
  const resultPath = scopedPath(path.join(paths.root, "results"), repo.upstream, `pr-${pr}-review.json`);
  // A Session continued from an earlier execute round may still write to the
  // Work's original result file, so accept either location for this round.
  const workResultPath = scopedPath(path.join(paths.root, "results"), repo.upstream, `${number}.json`);
  mkdirSync(path.dirname(resultPath), { recursive: true });
  const logFile = scopedPath(paths.logs, repo.upstream, `review-${pr}.jsonl`);
  mkdirSync(path.dirname(logFile), { recursive: true });
  // Results left over from earlier rounds must not be read as this round's.
  rmSync(resultPath, { force: true });
  rmSync(workResultPath, { force: true });

  const continuing = sessionAvailable(paths, repo.upstream, number, worktree.dir);
  if (!continuing) clearSession(paths, repo.upstream, number);
  const prompt = continuing
    ? buildIncrementalPrompt(feedback, resultPath)
    : buildFullPrompt(repo, number, pr, detail, feedback, worktree, resultPath);
  log.info("reviewing", { pr, session: continuing });

  try {
    await runAgent(prompt, worktree.dir, logFile, executeTimeoutMs, sessionArgs(paths, repo.upstream, number));
  } catch (error) {
    log.warn("review run failed", { pr, error: (error as Error).message });
    return { status: "stuck", summary: "", replies: [] };
  }

  type RawResult = { status?: string; summary?: string; replies?: { id?: number; body?: string }[] };
  const readResult = (file: string): RawResult | undefined => {
    try {
      return extractJson<RawResult>(readFileSync(file, "utf8"));
    } catch {
      return undefined;
    }
  };
  const parsed = readResult(resultPath) ?? readResult(workResultPath);

  const replies = (parsed?.replies ?? [])
    .filter((reply): reply is { id: number; body: string } => typeof reply.id === "number" && typeof reply.body === "string")
    .map((reply) => ({ id: reply.id, body: reply.body }));

  if (parsed?.status !== "done") {
    return { status: "stuck", summary: parsed?.summary ?? "review run produced no result", replies };
  }
  return { status: "done", summary: parsed.summary ?? "", replies };
}

export async function postReplies(
  repo: CodeRepo,
  pr: number,
  replies: { id: number; body: string }[],
  feedback: Feedback[],
  commitToken: string,
): Promise<number[]> {
  const posted: number[] = [];
  for (const reply of replies) {
    const source = feedback.find((item) => item.id === reply.id);
    const body = reply.body.replaceAll("{{commit}}", commitToken);
    try {
      if (source?.kind === "inline") {
        await gh(["api", "-X", "POST", `repos/${repo.upstream}/pulls/${pr}/comments/${reply.id}/replies`, "-f", `body=${body}`]);
      } else {
        const target = source?.kind === "issue" ? pr : pr;
        await gh(["api", "-X", "POST", `repos/${repo.upstream}/issues/${target}/comments`, "-f", `body=${body}`]);
      }
      posted.push(reply.id);
    } catch (error) {
      log.warn("reply failed", { pr, comment: reply.id, error: (error as Error).message.slice(0, 200) });
    }
  }
  return posted;
}

export function appendReviewLog(paths: Paths, pr: number, payload: unknown): void {
  appendFileSync(path.join(paths.logs, "review-events.jsonl"), JSON.stringify({ at: new Date().toISOString(), pr, payload }) + "\n");
}
