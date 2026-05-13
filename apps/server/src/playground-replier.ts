// apps/server/src/playground-replier.ts
// Single-reply playground generator. Delegates the prompt entirely to
// buildReplyPrompt so the playground stays in lockstep with the real bot.
// The 5-candidate / multi-lens flow lives in candidate-replier.ts.

import { defaultExec, type ExecFn } from "./exec.js";
import { buildReplyPrompt, type SessionTurn } from "./reply-prompt.js";

export interface PlaygroundReplyResult {
  reply: string;
  prompt: string;
}

export async function generatePlaygroundReply(
  avatarName: string,
  personId: string,
  session: SessionTurn[],
  opts: { exec?: ExecFn } = {},
): Promise<PlaygroundReplyResult> {
  const exec = opts.exec ?? defaultExec;
  const prompt = await buildReplyPrompt({ avatarName, personId, session });
  const { code, stdout, stderr } = await exec("claude", ["-p", "-"], prompt);
  if (code !== 0) throw new Error(`claude exit ${code}: ${stderr.trim()}`);
  const reply = stdout.trim();
  if (!reply) throw new Error("claude returned empty reply");
  return { reply, prompt };
}

export type { SessionTurn as PlaygroundTurn };
