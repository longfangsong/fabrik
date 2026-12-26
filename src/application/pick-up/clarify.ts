import type { ClarificationQuestion } from "../../domain/triage.ts";
import type { Work } from "../../domain/work.ts";
import { commentOnIssue, listIssueComments, loadIssueDetail } from "../../infra/github/issues.ts";
import { logger } from "../../infra/log.ts";
import type { Factory } from "../factory.ts";

const log = logger("clarification");

/** Posts a Clarification request or, once those are used up, a Too-big reminder; returns where the slot goes. */
export async function clarify(
  { botLogin }: Factory,
  work: Work,
  verdict: { reason: string; questions: ClarificationQuestion[] },
): Promise<"need_clarify" | "done"> {
  const { author } = await loadIssueDetail(work.upstream, work.issueNumber);

  if (work.clarificationExhausted) {
    await postBestEffort(work, renderTooBigReminder(botLogin, author, verdict.reason), "too-big reminder posted");
    return "done";
  }

  const comments = await listIssueComments(work.upstream, work.issueNumber).catch((error: unknown) => {
    log.warn("could not list comments for handled Clarifications", {
      number: work.issueNumber,
      error: (error as Error).message.slice(0, 200),
    });
    return [];
  });

  await postBestEffort(work, renderClarificationRequest(botLogin, author, verdict.questions), "clarification request posted");
  work.recordClarificationRequest(comments, author);
  log.info("clarification requested", { repo: work.upstream, number: work.issueNumber, round: work.clarificationRounds });
  return "need_clarify";
}

function renderDisclosure(botLogin: string): string {
  return `🤖 Commented by **${botLogin}**, an automated agent.`;
}

function renderClarificationRequest(botLogin: string, author: string, questions: ClarificationQuestion[]): string {
  const items = questions
    .map((item, index) => `${index + 1}. ${item.question}\n   → ${item.suggestion}`)
    .join("\n\n");
  return [`@${author}`, "", items, "", renderDisclosure(botLogin)].join("\n");
}

function renderTooBigReminder(botLogin: string, author: string, reason: string): string {
  return [`@${author} Maybe too big to do by Fabrik — ${reason}`, "", renderDisclosure(botLogin)].join("\n");
}

/** A failed post is logged and never changes the Triage conclusion, and is not retried. */
async function postBestEffort(work: Work, body: string, logMessage: string): Promise<void> {
  const about = { repo: work.upstream, number: work.issueNumber };
  try {
    await commentOnIssue(work.upstream, work.issueNumber, body);
    log.info(logMessage, about);
  } catch (error) {
    log.warn(`${logMessage} failed`, { ...about, error: (error as Error).message.slice(0, 200) });
  }
}
