import { mkdirSync } from "node:fs";
import path from "node:path";
import { runProcess } from "../process.ts";

const TOOLSET = "read,bash,edit,write";

/** Runs the pi coding agent with tools, continuing the Session `sessionArgs` names. */
export async function runAgent(
  prompt: string,
  cwd: string,
  logFile: string,
  timeoutMs: number,
  sessionArgs: string[],
): Promise<void> {
  mkdirSync(path.dirname(logFile), { recursive: true });
  await runPi([...sessionArgs, "--tools", TOOLSET, prompt], { cwd, timeoutMs, logFile });
}

/** Asks pi without tools or Session, for a judgment only; returns its last message. */
export async function askAgent(prompt: string, logFile: string, timeoutMs: number): Promise<string> {
  return lastAssistantText(await runPi(["--no-tools", "--no-session", prompt], { timeoutMs, logFile }));
}

async function runPi(args: string[], options: { cwd?: string; timeoutMs: number; logFile: string }): Promise<string> {
  const { code, stdout, stderr } = await runProcess("pi", ["-p", "--mode", "json", ...args], options);
  if (code !== 0) throw new Error(`agent exited ${String(code)}: ${stderr.trim().slice(0, 500)}`);
  return stdout;
}

function lastAssistantText(events: string): string {
  let last = "";
  for (const line of events.split("\n")) {
    if (line.trim() === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    const event = parsed as { type?: string; message?: { role?: string; content?: unknown } };
    if (event.type !== "message_end" || event.message?.role !== "assistant") continue;
    const content = event.message.content;
    if (!Array.isArray(content)) continue;
    const text = content
      .filter((part): part is { type: string; text: string } => {
        const candidate = part as { type?: string; text?: unknown };
        return candidate.type === "text" && typeof candidate.text === "string";
      })
      .map((part) => part.text)
      .join("");
    if (text !== "") last = text;
  }
  return last;
}

/** The outermost JSON object in a text that may have prose around it. */
export function extractJson<T>(text: string): T | undefined {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1)) as T;
  } catch {
    return undefined;
  }
}
