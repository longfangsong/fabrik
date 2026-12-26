import type { CodeRepo } from "../../domain/code-repo.ts";
import type { Feedback } from "../../domain/feedback.ts";
import type { IssueDetail } from "../../domain/issue.ts";
import type { Work } from "../../domain/work.ts";
import { runAgent } from "../../infra/agent/pi.ts";
import { clearResult, readResult, reviewResultFile, workResultFile } from "../../infra/agent/result-file.ts";
import { clearSession, sessionArgs, sessionAvailable } from "../../infra/agent/session.ts";
import { push, revision } from "../../infra/git/git.ts";
import type { Worktree } from "../../infra/git/worktree.ts";
import { replyInline } from "../../infra/github/feedback.ts";
import { commentOnIssue, loadIssueDetail } from "../../infra/github/issues.ts";
import { logger } from "../../infra/log.ts";
import { scopedPath } from "../../infra/paths.ts";
import type { Factory } from "../factory.ts";
import { renderIssue } from "../issue-prompt.ts";
import { locateWorktree } from "../worktree.ts";

const log = logger("review");

type Reply = { id: number; body: string };

/** Has the agent respond to Feedback, pushes what it changed and posts its replies; returns where the slot goes. */
export async function answerFeedback(
  factory: Factory,
  repo: CodeRepo,
  work: Work,
  pr: number,
  items: Feedback[],
): Promise<"waiting_for_ci" | "waiting_for_review"> {
  let next: "waiting_for_ci" | "waiting_for_review" = "waiting_for_review";
  const worktree = await locateWorktree(factory, repo, work);
  const { dir, branch } = worktree;

  // Push any unpushed commits from a previous interrupted pass.
  const before = await revision(dir, "HEAD");
  if (before !== undefined && before !== (await revision(dir, `origin/${branch}`))) {
    try {
      await push(dir, branch);
      next = "waiting_for_ci";
      log.info("pushed pending commit", { pr, head: before.slice(0, 7) });
    } catch (error) {
      log.warn("pending push failed", { pr, error: (error as Error).message });
    }
  }

  const detail = await loadIssueDetail(work.upstream, work.issueNumber);
  const outcome = await runRound(factory, work, pr, detail, items, worktree);
  log.info("review handled", { pr, done: outcome.done, replies: outcome.replies.length });

  // A failed pass must not consume the feedback.
  if (!outcome.done) return next;

  const after = await revision(dir, "HEAD");
  if (after !== undefined && after !== before) {
    try {
      await push(dir, branch);
    } catch (error) {
      log.warn("push failed, feedback will be retried next tick", { pr, error: (error as Error).message });
      return "waiting_for_review"; // don't mark handled; retry next tick
    }
    next = "waiting_for_ci";
  }

  if (outcome.replies.length > 0) {
    const posted = await postReplies(work.upstream, pr, outcome.replies, items, after?.slice(0, 7) ?? "");
    log.info("replies posted", { pr, posted });
  }

  work.addHandledFeedback(items.map((item) => item.id));
  // Persist here explicitly: do not rely on the later releaseSlot save to carry this change.
  factory.works.save(work);
  return next;
}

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
  work: Work,
  pr: number,
  detail: IssueDetail,
  feedback: Feedback[],
  worktree: Worktree,
  resultPath: string,
): string {
  return [
    SYSTEM,
    "",
    `CodeRepo: ${work.upstream}`,
    `Pull request: #${pr}`,
    `Branch: ${worktree.branch} (base ${worktree.base})`,
    `Result file: ${resultPath}`,
    "",
    "## Issue",
    renderIssue(work.issueNumber, detail),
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

/** One agent pass over the Feedback. */
async function runRound(
  { config, paths }: Factory,
  work: Work,
  pr: number,
  detail: IssueDetail,
  feedback: Feedback[],
  worktree: Worktree,
): Promise<{ done: boolean; replies: Reply[] }> {
  const { upstream, issueNumber: number } = work;
  const resultPath = reviewResultFile(paths, upstream, pr);
  // A Session continued from an earlier execute round may still write to the
  // Work's original result file, so accept either location for this round.
  const workResultPath = workResultFile(paths, upstream, number);
  clearResult(resultPath);
  clearResult(workResultPath);
  const logFile = scopedPath(paths.logs, upstream, `review-${pr}.jsonl`);

  const continuing = sessionAvailable(paths, upstream, number, worktree.dir);
  if (!continuing) clearSession(paths, upstream, number);
  const prompt = continuing
    ? buildIncrementalPrompt(feedback, resultPath)
    : buildFullPrompt(work, pr, detail, feedback, worktree, resultPath);
  log.info("reviewing", { pr, session: continuing });

  try {
    await runAgent(prompt, worktree.dir, logFile, config.executeTimeoutMs, sessionArgs(paths, upstream, number));
  } catch (error) {
    log.warn("review run failed", { pr, error: (error as Error).message });
    return { done: false, replies: [] };
  }

  const result = readResult(resultPath) ?? readResult(workResultPath);
  const replies = (result?.replies ?? [])
    .filter((reply): reply is Reply => typeof reply.id === "number" && typeof reply.body === "string")
    .map(({ id, body }) => ({ id, body }));
  return { done: result?.status === "done", replies };
}

/** Best-effort: a reply that cannot be posted is logged and skipped. Returns the ids answered. */
async function postReplies(
  upstream: string,
  pr: number,
  replies: Reply[],
  feedback: Feedback[],
  commit: string,
): Promise<number[]> {
  const posted: number[] = [];
  for (const reply of replies) {
    const inline = feedback.find((item) => item.id === reply.id)?.kind === "inline";
    const body = reply.body.replaceAll("{{commit}}", commit);
    try {
      if (inline) await replyInline(upstream, pr, reply.id, body);
      else await commentOnIssue(upstream, pr, body);
      posted.push(reply.id);
    } catch (error) {
      log.warn("reply failed", { pr, comment: reply.id, error: (error as Error).message.slice(0, 200) });
    }
  }
  return posted;
}
