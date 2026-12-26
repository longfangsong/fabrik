import assert from "node:assert/strict";
import { test } from "node:test";
import { hasFreeSlot } from "./slot.ts";
import { MAX_CLARIFICATION_ROUNDS, Work } from "./work.ts";

test("a done work goes nowhere", () => {
  assert.throws(() => new Work("o/r", 1, "done").transitionTo("queued"));
});

test("a pull request is recorded once, and only while working on it", () => {
  assert.throws(() => { new Work("o/r", 1, "queued").pr = 5; });
  const work = new Work("o/r", 1, "editing_pr");
  work.pr = 5;
  assert.throws(() => { work.pr = 6; });
});

test("only what the issue author says after a request is a new clarification", () => {
  const work = new Work("o/r", 1, "editing_pr");
  const before = [{ id: 1, author: "author" }, { id: 2, author: "other" }];
  work.recordClarificationRequest(before, "author");
  assert.equal(work.hasNewClarification([...before, { id: 3, author: "other" }], "author"), false);
  assert.equal(work.hasNewClarification([...before, { id: 4, author: "author" }], "author"), true);
});

test("clarification is exhausted after the last allowed request", () => {
  const work = new Work("o/r", 1, "editing_pr");
  for (let round = 0; round < MAX_CLARIFICATION_ROUNDS; round += 1) {
    assert.equal(work.clarificationExhausted, false);
    work.recordClarificationRequest([], "author");
  }
  assert.equal(work.clarificationExhausted, true);
});

test("an interrupted work is queued again only when nothing was published", () => {
  assert.equal(new Work("o/r", 1, "editing_pr").afterInterruption, "queued");
  assert.equal(new Work("o/r", 1, "editing_pr", 5).afterInterruption, "done");
});

test("slots are limited per repo and across the factory", () => {
  const limits = { maxPerRepo: 1, maxGlobal: 2 };
  const running = (upstream: string): Work => new Work(upstream, 9, "editing_pr");
  const work = new Work("o/a", 1, "queued");
  assert.equal(hasFreeSlot(work, [running("o/b")], limits), true);
  assert.equal(hasFreeSlot(work, [running("o/a")], limits), false);
  assert.equal(hasFreeSlot(work, [running("o/b"), running("o/c")], limits), false);
  assert.throws(() => hasFreeSlot(running("o/a"), [], limits));
});
