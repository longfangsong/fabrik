import { hasFreeSlot, type ReleaseTo } from "../domain/slot.ts";
import type { Work } from "../domain/work.ts";
import type { Factory } from "./factory.ts";
import { transition } from "./transition.ts";

/**
 * Claiming and releasing Slots. Whether one is free is decided in domain/slot.ts; the
 * queue order lives in `WorkRepository.queued()`.
 *
 * - Claiming never awaits, so concurrent ticks cannot over-admit between counting and writing.
 * - Every claimed slot must be released exactly once, from a finally block.
 * - Only `claimNext` decides who starts; nothing else walks the queue.
 */

/** On success the work becomes `editing_pr` and is persisted; without a free slot nothing changes. */
export function claimSlot(factory: Factory, work: Work): boolean {
  if (!hasFreeSlot(work, factory.works.byState("editing_pr"), factory.config)) return false;
  transition(factory, work, "editing_pr");
  return true;
}

/**
 * Claims slots down the queue until capacity runs out and returns what it got.
 * FIFO inside a repo; rotation between repos comes from `maxPerRepo`.
 */
export function claimNext(factory: Factory): Work[] {
  return factory.works.queued().filter((work) => claimSlot(factory, work));
}

/** The work must be holding a slot, and lands in `next`. Releasing twice throws. */
export function releaseSlot(factory: Factory, work: Work, next: ReleaseTo): void {
  if (work.state !== "editing_pr") throw new Error(`the work holds no slot (state ${work.state})`);
  transition(factory, work, next);
}
