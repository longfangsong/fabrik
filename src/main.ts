import { mkdirSync } from "node:fs";
import { declareCodeRepo, removeCodeRepo } from "./application/code-repos.ts";
import { runFactory } from "./application/index.ts";
import { parseArgs } from "./cli.ts";
import { loadConfig } from "./infra/config.ts";
import { loadPaths } from "./infra/paths.ts";
import { CodeRepoRepository } from "./infra/persistence/code-repos.ts";
import { openDb } from "./infra/persistence/db.ts";
import { WorkRepository } from "./infra/persistence/works.ts";

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const root = process.cwd();
  const config = await loadConfig(root);
  const paths = loadPaths(root);
  mkdirSync(paths.work, { recursive: true });

  const db = openDb(paths.db);
  const codeRepos = new CodeRepoRepository(db);
  const upstream = args.operand ?? "";

  switch (args.command) {
    case "repo-add":
      declareCodeRepo(codeRepos, upstream);
      process.stdout.write(`declared ${upstream}\n`);
      return;
    case "repo-rm":
      removeCodeRepo(codeRepos, paths, upstream);
      process.stdout.write(`removed ${upstream} and its works\n`);
      return;
    case "run":
      await runFactory({
        config,
        paths,
        works: new WorkRepository(db),
        codeRepos,
        token: process.env.TOKEN,
        repoFilter: args.repoFilter,
      });
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`fatal: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exit(1);
});
