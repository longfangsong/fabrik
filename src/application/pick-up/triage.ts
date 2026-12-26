import { MAX_CLARIFICATION_QUESTIONS, toVerdict, type Verdict } from "../../domain/triage.ts";
import type { Work } from "../../domain/work.ts";
import path from "node:path";
import { askAgent, extractJson } from "../../infra/agent/pi.ts";
import { loadIssueDetail } from "../../infra/github/issues.ts";
import { logger } from "../../infra/log.ts";
import type { Factory } from "../factory.ts";
import { renderIssue } from "../issue-prompt.ts";

const log = logger("triage");

const SYSTEM = `You triage GitHub issues for an autonomous coding agent.
Read the issue and decide exactly one lane.

take         - the big direction (what to do, scope, acceptance) is clear enough that the agent can produce
               a correct pull request. Implementation details (tool/dependency choice, file structure,
               naming, specific code) are for the agent to decide; do not require them to be specified.
need-clarify - not ruled out, but a piece of information only the issue author can give is missing, and
               once given the work could be taken. Ask only about the big direction; never ask the author
               to confirm implementation details.
leave        - anything else: too large, needs a design discussion, question-style issues, needs hardware
               or manual verification, already looks handled, or clearly not doable.

Rules:
- Prefer take over need-clarify when a reasonable default lets the agent proceed.
- Choose need-clarify only when the missing information only a human can give and would make the work doable.
- When unsure, choose leave.
- Judge two separate axes: how hard it is, and how completely its big direction is specified.
- Never invent facts about the repository.
- Write the reason, and every question and suggestion, in the same language as the issue.
- For need-clarify, ask at most ${MAX_CLARIFICATION_QUESTIONS} questions; each must have a suggested default answer.

Answer with one JSON object and nothing else:
{"lane":"take","reason":"one short sentence"}
{"lane":"leave","reason":"one short sentence"}
{"lane":"need-clarify","reason":"one short sentence","questions":[{"question":"...","suggestion":"..."}]}`;

/** Has the issue judged. A judgment that fails or makes no sense is a `leave`. */
export async function triage({ config, paths }: Factory, work: Work, context: string): Promise<Verdict> {
  const number = work.issueNumber;
  const startedAt = Date.now();
  const logFile = path.join(paths.logs, `triage-${number}.jsonl`);
  const detail = await loadIssueDetail(work.upstream, number);
  const prompt = [SYSTEM, "", `CodeRepo: ${work.upstream}`, "", context, "", renderIssue(number, detail)].join("\n");

  let verdict: Verdict | undefined;
  let fallback: "unparseable" | "timeout" | "pi-error" | undefined;
  try {
    verdict = toVerdict(extractJson(await askAgent(prompt, logFile, config.triageTimeoutMs)));
    if (verdict === undefined) {
      fallback = "unparseable";
      log.warn("triage output unparseable", { number, log: logFile });
      verdict = { lane: "leave", reason: "unparseable triage output" };
    }
  } catch (error) {
    const timeout = (error as { timedOut?: boolean }).timedOut === true;
    fallback = timeout ? "timeout" : "pi-error";
    log.warn("triage call failed", { number, timeout });
    verdict = { lane: "leave", reason: "triage call failed" };
  }

  log.info("triaged", {
    repo: work.upstream,
    number,
    lane: verdict.lane,
    reason: verdict.reason,
    fallback,
    durationMs: Date.now() - startedAt,
  });
  return verdict;
}
