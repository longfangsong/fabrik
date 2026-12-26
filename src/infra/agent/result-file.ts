import { mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { scopedPath, type Paths } from "../paths.ts";
import { extractJson } from "./pi.ts";

/** The Result as the agent wrote it: any field may be missing. */
export type RawResult = { status?: string; summary?: string; replies?: { id?: number; body?: string }[] };

/** Where the rounds that work on the issue leave their Result. */
export function workResultFile(paths: Paths, upstream: string, issueNumber: number): string {
  return scopedPath(paths.results, upstream, `${issueNumber}.json`);
}

/** Where the rounds that answer Feedback leave their Result. */
export function reviewResultFile(paths: Paths, upstream: string, pr: number): string {
  return scopedPath(paths.results, upstream, `pr-${pr}-review.json`);
}

/** Makes room for this round's Result: one left over from an earlier round must not be read as this round's. */
export function clearResult(file: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  rmSync(file, { force: true });
}

export function readResult(file: string): RawResult | undefined {
  try {
    return extractJson<RawResult>(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}
