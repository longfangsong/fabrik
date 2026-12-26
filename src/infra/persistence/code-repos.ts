import { DatabaseSync } from "node:sqlite";
import type { CodeRepo } from "../../domain/code-repo.ts";

type Row = { upstream: string; added_at: string };

function toCodeRepo(row: Row): CodeRepo {
  return { upstream: row.upstream, addedAt: row.added_at };
}

export class CodeRepoRepository {
  readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  list(): CodeRepo[] {
    return (this.db.prepare("select upstream, added_at from code_repos order by upstream").all() as Row[]).map(
      toCodeRepo,
    );
  }

  get(upstream: string): CodeRepo | undefined {
    const row = this.db.prepare("select upstream, added_at from code_repos where upstream = ?").get(upstream) as
      | Row
      | undefined;
    return row === undefined ? undefined : toCodeRepo(row);
  }

  /** Declares a code repo, keeping the row (and its works) if it already exists. */
  declare(upstream: string): void {
    this.db
      .prepare("insert into code_repos (upstream, added_at) values (?, ?) on conflict(upstream) do nothing")
      .run(upstream, new Date().toISOString());
  }

  remove(upstream: string): void {
    this.db.prepare("delete from code_repos where upstream = ?").run(upstream);
  }
}
