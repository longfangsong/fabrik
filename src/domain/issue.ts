/** An issue as the agents see it: title, body and comments. */
export type IssueDetail = { author: string; title: string; body: string; comments: string[] };

/** One comment on an issue, with what it takes to tell a Clarification from the rest. */
export type IssueComment = { id: number; author: string };

/** An open issue as far as eligibility is concerned. */
export type OpenIssue = {
  number: number;
  assigneeCount: number;
  labelNames: readonly string[];
  createdAt: string;
};

/** What may have happened to an issue while its Work waited. Absent facts could not be read. */
export type IssueProgress = { state?: string; assignee?: string; hasLinkedPullRequest: boolean };

const SKIP_LABELS = new Set(["question"]);

/** Why an issue does not become a Work; undefined means it is eligible. */
export function rejectionReason(issue: OpenIssue, addedAt: string | undefined): string | undefined {
  if (issue.assigneeCount > 0) return "assigned";
  if (issue.labelNames.some((name) => SKIP_LABELS.has(name.toLowerCase()))) return "question-label";
  // The query already cuts at day granularity; this settles the boundary day.
  if (addedAt !== undefined && issue.createdAt <= addedAt) return "before-added";
  return undefined;
}

/** Why a waiting Work is no longer ours to do. A fact that could not be read never drops the Work. */
export function staleReason(progress: IssueProgress): string | undefined {
  if (progress.state !== undefined && progress.state !== "open") return `issue is ${progress.state}`;
  if (progress.assignee !== undefined) return `claimed by ${progress.assignee}`;
  if (progress.hasLinkedPullRequest) return "a pull request already references it";
  return undefined;
}
