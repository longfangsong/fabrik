import assert from "node:assert/strict";
import { test } from "node:test";
import { pendingFeedback, type Feedback } from "./feedback.ts";
import { takenOverBy } from "./pr-situation.ts";

test("our own words, handled items and noise are not pending", () => {
  const body = "please rename this variable";
  const all: Feedback[] = [
    { id: 1, kind: "inline", author: "human", body },
    { id: 2, kind: "inline", author: "bot", body },
    { id: 3, kind: "inline", author: "human", body },
    { id: 4, kind: "issue", author: "human", body: "LGTM, thanks!" },
    { id: 5, kind: "review", author: "human", body: "", reviewState: "commented" },
    { id: 6, kind: "review", author: "human", body: "", reviewState: "changes_requested" },
  ];
  assert.deepEqual(pendingFeedback(all, [3], "bot").map((item) => item.id), [1, 6]);
});

test("a foreign commit is a takeover only on an open pull request", () => {
  assert.equal(takenOverBy("open", ["bot", undefined], "bot"), undefined);
  assert.equal(takenOverBy("open", ["bot", "human"], "bot"), "human");
  assert.equal(takenOverBy("merged", ["bot", "human"], "bot"), undefined);
});
