import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const MIGRATIONS = [
  `
  create table code_repos (
    upstream text primary key,
    added_at text not null
  );

  create table works (
    upstream     text not null references code_repos(upstream) on delete cascade,
    issue_number integer not null,
    state        text not null check (state in ('queued', 'editing_pr', 'waiting_for_ci', 'waiting_for_review', 'done')),
    pr_number    integer,
    handled      text,
    primary key (upstream, issue_number)
  );
  `,
  `
  create table works_v2 (
    upstream          text not null references code_repos(upstream) on delete cascade,
    issue_number      integer not null,
    state             text not null check (state in ('queued', 'editing_pr', 'waiting_for_ci', 'waiting_for_review', 'need_clarify', 'done')),
    pr_number         integer,
    handled           text,
    clarification_rounds    integer not null default 0,
    handled_clarifications  text,
    primary key (upstream, issue_number)
  );

  insert into works_v2 (upstream, issue_number, state, pr_number, handled)
    select upstream, issue_number, state, pr_number, handled from works;

  drop table works;
  alter table works_v2 rename to works;
  `,
];

export function openDb(file: string): DatabaseSync {
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("pragma journal_mode = wal");
  db.exec("pragma foreign_keys = on");

  const { user_version: version } = db.prepare("pragma user_version").get() as { user_version: number };
  for (let index = version; index < MIGRATIONS.length; index += 1) {
    db.exec(MIGRATIONS[index] as string);
    db.exec(`pragma user_version = ${index + 1}`);
  }
  return db;
}
