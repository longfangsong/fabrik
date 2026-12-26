/** Triage：对一条 issue 决定接还是不接的那一次判断。这里只有结论的词汇与"什么算有效结论"。 */

export type Lane = "take" | "need-clarify" | "leave";

export type ClarificationQuestion = { question: string; suggestion: string };

export type Verdict =
  | { lane: "take" | "leave"; reason: string }
  | { lane: "need-clarify"; reason: string; questions: ClarificationQuestion[] };

export const MAX_CLARIFICATION_QUESTIONS = 3;

/** Questions without a suggested default do not count; those beyond the limit are cut. */
function validQuestions(value: unknown): ClarificationQuestion[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item): ClarificationQuestion => {
      const candidate = (item ?? {}) as { question?: unknown; suggestion?: unknown };
      return {
        question: typeof candidate.question === "string" ? candidate.question.trim() : "",
        suggestion: typeof candidate.suggestion === "string" ? candidate.suggestion.trim() : "",
      };
    })
    .filter((item) => item.question !== "" && item.suggestion !== "")
    .slice(0, MAX_CLARIFICATION_QUESTIONS);
}

/** Accepts what the judge answered, or undefined when it is no verdict: need-clarify with nothing to ask is not one. */
export function toVerdict(answer: unknown): Verdict | undefined {
  const { lane, reason: rawReason, questions: rawQuestions } = (answer ?? {}) as Record<string, unknown>;
  const reason = typeof rawReason === "string" && rawReason.trim() !== "" ? rawReason.trim() : "(no reason)";

  if (lane === "take" || lane === "leave") return { lane, reason };
  if (lane !== "need-clarify") return undefined;

  const questions = validQuestions(rawQuestions);
  return questions.length === 0 ? undefined : { lane, reason, questions };
}
