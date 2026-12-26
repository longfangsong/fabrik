// 命令行参数解析。

export type Command = "run" | "repo-add" | "repo-rm";
export type Args = { command: Command; operand: string | undefined; repoFilter: string | undefined };

export function parseArgs(argv: string[]): Args {
  const args: Args = { command: "run", operand: undefined, repoFilter: undefined };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] as string;
    if (arg === "--repo") {
      args.repoFilter = argv[index + 1];
      index += 1;
      if (args.repoFilter === undefined) throw new Error("--repo needs an owner/name value");
    } else if (arg === "--help" || arg === "-h") {
      process.stdout.write(
        [
          "usage: node src/main.ts [--repo owner/name]",
          "       node src/main.ts repo add <owner/name>",
          "       node src/main.ts repo rm <owner/name>",
          "",
        ].join("\n"),
      );
      process.exit(0);
    } else if (arg === "repo" && argv[index + 1] !== undefined) {
      const verb = argv[index + 1];
      if (verb !== "add" && verb !== "rm") throw new Error(`unknown repo command ${String(verb)}`);
      args.command = verb === "add" ? "repo-add" : "repo-rm";
      index += 2;
      args.operand = argv[index];
      if (args.operand === undefined) throw new Error(`repo ${verb} needs an owner/name value`);
    } else if (args.command === "run" && !arg.startsWith("-")) {
      throw new Error(`unknown argument ${String(arg)}`);
    }
  }
  return args;
}
