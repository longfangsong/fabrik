import { logger } from "../log.ts";
import { gh, ghJson } from "./client.ts";

const log = logger("workspace");

const FORK_TIMEOUT_MS = 60_000;
const FORK_POLL_MS = 2_000;

/** Login of the account the token belongs to. */
export async function currentLogin(): Promise<string> {
  return (await ghJson<{ login: string }>(["api", "user"])).login;
}

export async function loadRepoFacts(upstream: string): Promise<{ archived: boolean; allowsForking: boolean }> {
  const meta = await ghJson<{ allow_forking: boolean; archived: boolean }>(
    ["api", `repos/${upstream}`, "--jq", "{allow_forking,archived}"],
  );
  return { archived: meta.archived, allowsForking: meta.allow_forking };
}

export async function defaultBranch(upstream: string): Promise<string> {
  return (await gh(["api", `repos/${upstream}`, "--jq", ".default_branch"])).trim();
}

/** Text of one file on the default branch; undefined when it cannot be read. */
export function readRepoFile(upstream: string, file: string): Promise<string | undefined> {
  return readContent(`repos/${upstream}/contents/${file}`);
}

/** The README, whatever its file name; undefined when it cannot be read. */
export function readReadme(upstream: string): Promise<string | undefined> {
  return readContent(`repos/${upstream}/readme`);
}

async function readContent(endpoint: string): Promise<string | undefined> {
  try {
    return Buffer.from(await gh(["api", endpoint, "-q", ".content"]), "base64").toString("utf8");
  } catch {
    return undefined;
  }
}

async function repoExists(fullName: string): Promise<boolean> {
  try {
    await gh(["api", `repos/${fullName}`, "--jq", ".full_name"]);
    return true;
  } catch {
    return false;
  }
}

/** Creates `fork` from `upstream` unless it exists, and waits until it can be used. */
export async function ensureFork(upstream: string, fork: string): Promise<void> {
  if (await repoExists(fork)) return;

  log.info("creating fork", { upstream, fork });
  try {
    await gh(["api", "-X", "POST", `repos/${upstream}/forks`]);
  } catch (error) {
    const message = (error as Error).message;
    if (message.includes("Resource not accessible by personal access token")) {
      throw new Error(
        `cannot fork ${upstream}: the token is a fine-grained PAT and fine-grained tokens cannot call the fork API. Use a classic PAT with the "repo" scope.`,
      );
    }
    throw error;
  }

  const deadline = Date.now() + FORK_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await repoExists(fork)) return;
    await new Promise((resolve) => setTimeout(resolve, FORK_POLL_MS));
  }
  throw new Error(`fork ${fork} did not become available within ${FORK_TIMEOUT_MS}ms`);
}
