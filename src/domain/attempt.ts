/** What one agent pass left behind: whether the process completed, and how many commits the branch is ahead of Base. */
export type Attempt = { completed: boolean; commits: number };

/** A first attempt is a fix only when the process completed with real commits: a claimed fix with an empty diff is not one. */
export function deservesPullRequest(attempt: Attempt): boolean {
  return attempt.completed && attempt.commits > 0;
}

/** A repair publishes whatever the branch gained: commits left over from earlier passes are still worth pushing. */
export function deservesPush(attempt: Attempt): boolean {
  return attempt.commits > 0;
}
