import assert from "node:assert/strict";
import { test } from "node:test";
import type { Feedback } from "./feedback.ts";
import { afterFailure, nextStep } from "./next-step.ts";
import type { PrSituation } from "./pr-situation.ts";
import { Work } from "./work.ts";

const comment: Feedback = { id: 1, kind: "inline", author: "human", body: "please rename this variable" };

function situation(overrides: Partial<PrSituation> = {}): PrSituation {
  return { pr: 5, state: "open", ci: "pending", takenOver: false, pendingFeedback: [], ...overrides };
}

test("a pull request that could not be read is left alone", () => {
  assert.equal(nextStep("waiting_for_ci", situation({ state: "unknown", ci: "red", takenOver: true })), null);
});

test("a work whose pull request is over or taken over is done", () => {
  for (const over of [{ state: "merged" }, { state: "closed" }, { takenOver: true }] as const) {
    assert.deepEqual(nextStep("waiting_for_ci", situation({ ...over, ci: "red" })), { to: "done" });
  }
});

test("red CI is repaired", () => {
  assert.deepEqual(nextStep("waiting_for_ci", situation({ ci: "red" })), { to: "editing_pr", via: { type: "repair" } });
});

test("green or absent CI hands over to review, pending CI waits", () => {
  assert.deepEqual(nextStep("waiting_for_ci", situation({ ci: "green" })), { to: "waiting_for_review" });
  assert.deepEqual(nextStep("waiting_for_ci", situation({ ci: "none" })), { to: "waiting_for_review" });
  assert.equal(nextStep("waiting_for_ci", situation({ ci: "pending" })), null);
});

test("feedback is answered during review, and only then", () => {
  const withFeedback = situation({ pendingFeedback: [comment] });
  assert.deepEqual(nextStep("waiting_for_review", withFeedback), {
    to: "editing_pr",
    via: { type: "answerFeedback", items: [comment] },
  });
  assert.equal(nextStep("waiting_for_ci", withFeedback), null);
  assert.equal(nextStep("waiting_for_review", situation()), null);
});

test("an agent pass that broke off can go back to where it came from", () => {
  const passes = [
    ["waiting_for_ci", { type: "repair" }],
    ["waiting_for_review", { type: "answerFeedback", items: [comment] }],
  ] as const;
  for (const [origin, via] of passes) {
    const work = new Work("o/r", 1, origin, 5);
    work.transitionTo("editing_pr");
    work.transitionTo(afterFailure(via.type === "repair" ? via : { ...via, items: [...via.items] }));
    assert.equal(work.state, origin);
  }
});
