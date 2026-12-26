import { readReadme, readRepoFile } from "../../infra/github/repos.ts";

const MAX_CONTEXT_CHARS = 4000;

function truncate(text: string | undefined): string {
  const trimmed = (text ?? "").trim();
  return trimmed.length <= MAX_CONTEXT_CHARS ? trimmed : `${trimmed.slice(0, MAX_CONTEXT_CHARS)}\n…[truncated]`;
}

/** The repository's own documentation, cut to fit a prompt. */
export async function loadRepoContext(upstream: string): Promise<string> {
  const [readme, context] = (await Promise.all([readReadme(upstream), readRepoFile(upstream, "CONTEXT.md")])).map(truncate);
  const parts: string[] = [];
  if (readme) parts.push(`## README\n${readme}`);
  if (context) parts.push(`## CONTEXT.md\n${context}`);
  return parts.length === 0 ? "(no repository documentation)" : parts.join("\n\n");
}
