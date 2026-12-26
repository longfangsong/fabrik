import type { PrSituation } from "./pr-situation.ts";
import type { State as WorkState } from "./work.ts";
import type { Feedback } from "./feedback.ts";

/**
 * NextStep：在这个局势下接下来应该做什么。null 就是"现在没有要做的动作"——
 * 这不是一个被包装成概念的等待，而是系统常态：大多数 tick 里大多数 Work 确实无动作可做。
 *
 * nextStep() 是纯函数：现实（PrSituation）进，下一步出；不碰 I/O，不碰时钟，可完整单测。
 * Slot 不在这里：`via` 的有无就是"要不要执行体、要不要占并行度配额"的唯一判据，
 * 那是执行器的资源模型，由它看着办，领域层只说"经由什么中转"。
 */

/** What an agent pass carries into a move. Repair needs nothing beyond the work itself; answering feedback brings the items to answer. */
export type Via = { type: "repair" } | { type: "answerFeedback"; items: Feedback[] };

/** Either a plain move, or a move into `editing_pr` for an agent pass. */
export type NextStep = { to: "done" | "waiting_for_review" } | { to: "editing_pr"; via: Via };

/**
 * Where an agent pass that broke off goes: back to where it came from, so the next
 * tick sees the same situation and tries again. Nothing was answered or published.
 */
export function afterFailure(via: Via): "waiting_for_ci" | "waiting_for_review" {
  return via.type === "repair" ? "waiting_for_ci" : "waiting_for_review";
}

/**
 * One pull request's fate, decided by priority — the order of these branches IS the
 * domain rule that used to live in the tick loop's call order:
 *
 * 1. The probe could not see → do nothing this tick and look again next time. Never guess.
 * 2. The PR is over (merged, closed) or a human took the wheel → stand down for good.
 * 3. CI red → repair, as many times as it takes: no round cap.
 * 4. CI settled green — or there is no CI at all ("none" is not "not yet green",
 *    it is "there is nothing to wait for") → hand over for review.
 * 5. Actionable feedback waiting → answer it. Noise never reaches here; the probe filters it.
 */
export function nextStep(work: WorkState, situation: PrSituation): NextStep | null {
  if (situation.state === "unknown") return null;

  if (situation.state !== "open" || situation.takenOver) {
    return { to: "done" };
  }

  if (work === "waiting_for_ci") {
    if (situation.ci === "red") return { to: "editing_pr", via: { type: "repair" } };
    if (situation.ci === "green" || situation.ci === "none") {
      return { to: "waiting_for_review" };
    }
    return null; // pending, or CI has not started and nothing says it never will
  }

  if (work === "waiting_for_review" && situation.pendingFeedback.length > 0) {
    return { to: "editing_pr", via: { type: "answerFeedback", items: situation.pendingFeedback } };
  }

  return null;
}
