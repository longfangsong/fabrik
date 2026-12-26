import type { CiState } from "../../domain/pr-situation.ts";
import { ghJson } from "./client.ts";

type WorkflowRun = { id: number; status: string; conclusion: string | null; created_at: string };

/** `detail` is diagnostic text for the log only. */
export type CiPoll = { state: CiState; detail: string };

/** The newest CI run triggered by `branch` after `sinceIso`, as a single snapshot. */
export async function latestRun(upstream: string, branch: string, sinceIso: string): Promise<CiPoll> {
  const runs = await ghJson<WorkflowRun[]>(
    ["api", `repos/${upstream}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=1`, "--jq", ".workflow_runs"],
  ).catch(() => [] as WorkflowRun[]);

  const run = runs.filter((candidate) => candidate.created_at >= sinceIso)[0];
  if (run === undefined) return { state: "none", detail: "no workflow run for this commit" };
  if (run.status !== "completed") return { state: "pending", detail: `workflow run ${run.id}: ${run.status}` };
  if (run.conclusion === "success") return { state: "green", detail: `workflow run ${run.id} succeeded` };
  if (run.conclusion === "action_required") return { state: "pending", detail: `workflow run ${run.id} awaiting approval` };
  return { state: "red", detail: `workflow run ${run.id}: ${run.conclusion ?? run.status}` };
}
