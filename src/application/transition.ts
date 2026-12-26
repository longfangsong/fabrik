import type { State, Work } from "../domain/work.ts";
import { clearSession } from "../infra/agent/session.ts";
import type { Factory } from "./factory.ts";

/**
 * transition 与 save 必须成对出现：改了状态不落库，重启后就丢了。
 * 所有状态变更都走这里——slots.ts 的 claim/release 也不例外。
 * 进入 done 是 Work 的终结：它的 Session 随之结束，不保留。
 */
export function transition(factory: Factory, work: Work, next: State): void {
  work.transitionTo(next);
  factory.works.save(work);
  if (next === "done") clearSession(factory.paths, work.upstream, work.issueNumber);
}
