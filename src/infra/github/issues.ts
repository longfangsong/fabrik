import type { IssueComment, IssueDetail, IssueProgress, OpenIssue } from "../../domain/issue.ts";
import { gh, ghJson } from "./client.ts";

const MAX_BODY_CHARS = 6000;
const MAX_COMMENTS = 20;
const MAX_COMMENT_CHARS = 800;

function truncate(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max)}\n…[truncated]`;
}

/** Open issues, cut at day granularity when `createdAfter` is given. */
export async function listOpenIssues(upstream: string, createdAfter: string | undefined): Promise<OpenIssue[]> {
  const args = [
    "issue",
    "list",
    "-R",
    upstream,
    "--state",
    "open",
    "--limit",
    "100",
    "--json",
    "number,createdAt,assignees,labels",
  ];
  if (createdAfter !== undefined) args.push("--search", `created:>=${createdAfter.slice(0, 10)}`);
  const raw = await ghJson<{ number: number; createdAt: string; assignees: unknown[]; labels: { name: string }[] }[]>(args);
  return raw.map((issue) => ({
    number: issue.number,
    assigneeCount: issue.assignees.length,
    labelNames: issue.labels.map((label) => label.name),
    createdAt: issue.createdAt,
  }));
}

/** What has happened to an issue so far. Facts that cannot be read are left out rather than guessed. */
export async function loadIssueProgress(upstream: string, number: number): Promise<IssueProgress> {
  const [issue, linked] = await Promise.all([
    ghJson<{ state: string; assignees: string[] }>(
      ["api", `repos/${upstream}/issues/${number}`, "--jq", "{state, assignees: [.assignees[].login]}"],
    ).catch(() => undefined),
    ghJson<unknown[]>(
      ["api", `repos/${upstream}/issues/${number}/timeline`, "--jq", '[.[] | select(.event == "cross-referenced") | .source.issue.pull_request] | map(select(. != null))'],
    ).catch(() => []),
  ]);
  return { state: issue?.state, assignee: issue?.assignees[0], hasLinkedPullRequest: linked.length > 0 };
}

/** Title, body and comments, truncated to prompt-sized limits. */
export async function loadIssueDetail(upstream: string, number: number): Promise<IssueDetail> {
  const raw = await ghJson<{ title: string; body: string; author: { login: string }; comments: { body: string }[] }>(
    ["issue", "view", String(number), "-R", upstream, "--json", "title,body,author,comments"],
  );
  return {
    author: raw.author.login,
    title: raw.title,
    body: truncate(raw.body ?? "", MAX_BODY_CHARS),
    comments: (raw.comments ?? []).slice(0, MAX_COMMENTS).map((c) => truncate(c.body ?? "", MAX_COMMENT_CHARS)),
  };
}

/** Issue comments with their author and id, for spotting Clarification from the issue author. */
export async function listIssueComments(upstream: string, number: number): Promise<IssueComment[]> {
  const raw = await ghJson<{ id: number; user: { login: string } }[]>(
    ["api", `repos/${upstream}/issues/${number}/comments?per_page=100`],
  );
  return raw.map((comment) => ({
    id: comment.id,
    author: comment.user.login,
  }));
}

/** Login of the issue author, used for @-mentioning in Clarification requests and reminders. */
export async function loadIssueAuthor(upstream: string, number: number): Promise<string> {
  return (await gh(["api", `repos/${upstream}/issues/${number}`, "--jq", ".user.login"])).trim();
}

/** Posts a comment on an issue; throws when GitHub rejects the request. */
export async function commentOnIssue(upstream: string, number: number, body: string): Promise<void> {
  await gh(["api", "-X", "POST", `repos/${upstream}/issues/${number}/comments`, "-f", `body=${body}`]);
}
