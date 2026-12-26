import type { Feedback, ReviewState } from "../../domain/feedback.ts";
import { gh, ghJson } from "./client.ts";

type RawInline = { id: number; user: { login: string }; body: string; path: string; line: number | null; created_at: string };
type RawIssue = { id: number; user: { login: string }; body: string; created_at: string };
type RawReview = { id: number; user: { login: string }; body: string; state: string; submitted_at: string | null };

/** Translate GitHub's review vocabulary into ours at the boundary; anything else is `other`. */
function toReviewState(state: string): ReviewState {
  if (state === "APPROVED") return "approved";
  if (state === "CHANGES_REQUESTED") return "changes_requested";
  if (state === "COMMENTED") return "commented";
  return "other";
}

/** Everything said on a pull request, by anyone, from the three places Feedback comes from. */
export async function fetchFeedback(upstream: string, pr: number): Promise<Feedback[]> {
  const [inline, issueComments, reviews] = await Promise.all([
    ghJson<RawInline[]>(["api", `repos/${upstream}/pulls/${pr}/comments?per_page=100`]).catch(
      () => [] as RawInline[],
    ),
    ghJson<RawIssue[]>(["api", `repos/${upstream}/issues/${pr}/comments?per_page=100`]).catch(
      () => [] as RawIssue[],
    ),
    ghJson<RawReview[]>(["api", `repos/${upstream}/pulls/${pr}/reviews?per_page=100`]).catch(() => [] as RawReview[]),
  ]);

  return [
    // Inline coordinates are prompt-rendering metadata, not domain facts: fold them into the body here.
    ...inline.map((item) => ({ id: item.id, kind: "inline" as const, author: item.user.login, body: `[${item.path}:${String(item.line ?? "?")}] ${item.body ?? ""}` })),
    ...issueComments.map((item) => ({ id: item.id, kind: "issue" as const, author: item.user.login, body: item.body ?? "" })),
    ...reviews
      .filter((item) => item.submitted_at !== null)
      .map((item) => ({ id: item.id, kind: "review" as const, author: item.user.login, body: item.body ?? "", reviewState: toReviewState(item.state) })),
  ];
}

/** Replies in the thread of an inline comment. */
export async function replyInline(upstream: string, pr: number, commentId: number, body: string): Promise<void> {
  await gh(["api", "-X", "POST", `repos/${upstream}/pulls/${pr}/comments/${commentId}/replies`, "-f", `body=${body}`]);
}
