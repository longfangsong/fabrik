import assert from "node:assert/strict";
import { test } from "node:test";
import { rejectionReason, staleReason } from "./issue.ts";
import { toVerdict } from "./triage.ts";

test("only unassigned, non-question issues opened after the repo was added are eligible", () => {
  const issue = { number: 1, assigneeCount: 0, labelNames: ["bug"], createdAt: "2026-01-02T00:00:00Z" };
  const addedAt = "2026-01-01T00:00:00Z";
  assert.equal(rejectionReason(issue, addedAt), undefined);
  assert.equal(rejectionReason({ ...issue, assigneeCount: 1 }, addedAt), "assigned");
  assert.equal(rejectionReason({ ...issue, labelNames: ["Question"] }, addedAt), "question-label");
  assert.equal(rejectionReason({ ...issue, createdAt: addedAt }, addedAt), "before-added");
});

test("a waiting work is stale once closed, claimed or referenced, but not when that is unknown", () => {
  assert.equal(staleReason({ hasLinkedPullRequest: false }), undefined);
  assert.equal(staleReason({ state: "open", hasLinkedPullRequest: false }), undefined);
  assert.equal(staleReason({ state: "closed", hasLinkedPullRequest: false }), "issue is closed");
  assert.equal(staleReason({ state: "open", assignee: "bob", hasLinkedPullRequest: false }), "claimed by bob");
  assert.equal(staleReason({ hasLinkedPullRequest: true }), "a pull request already references it");
});

test("an answer without a known lane, or with nothing to ask, is no verdict", () => {
  assert.equal(toVerdict(undefined), undefined);
  assert.equal(toVerdict({ lane: "maybe" }), undefined);
  assert.equal(toVerdict({ lane: "need-clarify", questions: [{ question: "which?" }, null] }), undefined);
  assert.deepEqual(toVerdict({ lane: "take", reason: " " }), { lane: "take", reason: "(no reason)" });
});

test("a verdict keeps at most three questions", () => {
  const verdict = toVerdict({ lane: "need-clarify", reason: "r", questions: Array(5).fill({ question: "q", suggestion: "s" }) });
  assert.equal(verdict?.lane === "need-clarify" && verdict.questions.length, 3);
});
