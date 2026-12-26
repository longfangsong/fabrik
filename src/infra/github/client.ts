import { execFile } from "node:child_process";

let token: string | undefined;

/** Called once at bootstrap; every gh call in the process uses this identity. */
export function configureGh(value: string): void {
  token = value;
  // Agents run with the inherited environment, so give them gh access too.
  process.env.GH_TOKEN = value;
}

/** For the one place that needs the raw secret: cloning over https. */
export function currentToken(): string {
  if (token === undefined) throw new Error("gh is not configured");
  return token;
}

export function gh(args: string[]): Promise<string> {
  if (token === undefined) throw new Error("gh is not configured");
  const auth = token;
  return new Promise((resolve, reject) => {
    execFile(
      "gh",
      args,
      {
        maxBuffer: 32 * 1024 * 1024,
        env: { ...process.env, GH_TOKEN: auth },
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(`gh ${args.join(" ")} failed: ${stderr.trim() || error.message}`));
          return;
        }
        resolve(stdout);
      },
    );
  });
}

export async function ghJson<T>(args: string[]): Promise<T> {
  return JSON.parse(await gh(args)) as T;
}
