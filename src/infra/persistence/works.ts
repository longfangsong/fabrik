import { DatabaseSync } from "node:sqlite";
import { type State, Work } from "../../domain/work.ts";

type Row = {
  upstream: string;
  issue_number: number;
  state: string;
  pr_number: number | null;
  handled: string | null;
  clarification_rounds: number;
  handled_clarifications: string | null;
};

const COLUMNS = "upstream, issue_number, state, pr_number, handled, clarification_rounds, handled_clarifications";

function toWork(row: Row): Work {
  return new Work(
    row.upstream,
    row.issue_number,
    row.state as State,
    row.pr_number ?? undefined,
    row.handled === null ? [] : (JSON.parse(row.handled) as number[]),
    row.clarification_rounds,
    row.handled_clarifications === null ? [] : (JSON.parse(row.handled_clarifications) as number[]),
  );
}

export class WorkRepository {
  readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  find(upstream: string, issueNumber: number): Work | undefined {
    const row = this.db
      .prepare(`select ${COLUMNS} from works where upstream = ? and issue_number = ?`)
      .get(upstream, issueNumber) as Row | undefined;
    return row === undefined ? undefined : toWork(row);
  }

  insert(upstream: string, issueNumber: number, state: State): void {
    this.db.prepare("insert into works (upstream, issue_number, state) values (?, ?, ?)").run(upstream, issueNumber, state);
  }

  /** Persists every mutable column of one work. */
  save(work: Work): void {
    this.db
      .prepare(
        "update works set state = ?, pr_number = ?, handled = ?, clarification_rounds = ?, handled_clarifications = ? where upstream = ? and issue_number = ?",
      )
      .run(
        work.state,
        work.pr ?? null,
        work.handledFeedbackIds.length === 0 ? null : JSON.stringify(work.handledFeedbackIds),
        work.clarificationRounds,
        work.handledClarificationIds.length === 0 ? null : JSON.stringify(work.handledClarificationIds),
        work.upstream,
        work.issueNumber,
      );
  }

  /** Works whose PR still needs attention: waiting on CI or on review. */
  open(): Work[] {
    return (
      this.db
        .prepare(
          `select ${COLUMNS} from works where state in ('waiting_for_ci', 'waiting_for_review') order by upstream, issue_number`,
        )
        .all() as Row[]
    ).map(toWork);
  }

  /**
   * Everything waiting, oldest issue number first: FIFO inside a repo. Rotation
   * between repos comes from the per-repo slot cap, not from this ordering.
   */
  queued(): Work[] {
    return (
      this.db.prepare(`select ${COLUMNS} from works where state = 'queued' order by issue_number, upstream`).all() as Row[]
    ).map(toWork);
  }

  byState(state: State): Work[] {
    return (
      this.db.prepare(`select ${COLUMNS} from works where state = ? order by upstream, issue_number`).all(state) as Row[]
    ).map(toWork);
  }
}
