import type { State, Work } from "./work.ts";

/**
 * Slot：同一时刻能有几条 Work 在动手。`editing_pr` 是唯一占 Slot 的状态，没有第二种表示。
 */
export type SlotLimits = {
  /** Concurrent works allowed inside one CodeRepo. */
  maxPerRepo: number;
  /** Concurrent works allowed across the whole Factory. */
  maxGlobal: number;
};

/** The only states a slot holder may be released into: not `editing_pr` (it still holds one) and not `queued` (requeuing is another road). */
export type ReleaseTo = "done" | "waiting_for_ci" | "waiting_for_review" | "need_clarify";

/** States that may take a slot; `editing_pr` already holds one, `done` never does. */
const CLAIMABLE: ReadonlySet<State> = new Set(["queued", "waiting_for_ci", "waiting_for_review"]);

/** Whether `work` may start next to the works already `running`. Throws when it was not claimable at all. */
export function hasFreeSlot(work: Work, running: readonly Work[], limits: SlotLimits): boolean {
  if (!CLAIMABLE.has(work.state)) throw new Error(`cannot claim a slot for a work in state ${work.state}`);

  if (running.length >= limits.maxGlobal) return false;
  return running.filter((other) => other.upstream === work.upstream).length < limits.maxPerRepo;
}
