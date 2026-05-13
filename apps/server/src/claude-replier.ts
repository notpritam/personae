// apps/server/src/claude-replier.ts
// Real-DM auto-reply path. Resolves the inbound (platform, handle) to a
// person_id when one exists so the unified prompt builder can ground the
// reply on the fan's facts/context/notes/learned/controls. Falls back to
// avatar-only grounding when the fan isn't yet known to the system.
//
// The 5-candidate path lives in candidate-replier.ts and shares the same
// prompt builder — so what you see in the playground == what the bot would
// actually send. Keep this module thin; richness lives in reply-prompt.ts.

import { resolveIdentity } from "@personae/persona";
import type { Platform } from "@personae/types";
import { defaultExec, type ExecFn } from "./exec.js";
import { buildReplyPrompt } from "./reply-prompt.js";

export type { ExecFn };

export async function generateReply(
  avatar: string,
  platform: Platform,
  handle: string,
  opts: { exec?: ExecFn } = {},
): Promise<string> {
  const exec = opts.exec ?? defaultExec;
  const personId = await resolveIdentity(avatar, platform, handle);
  const prompt = await buildReplyPrompt({
    avatarName: avatar,
    ...(personId !== null ? { personId } : {}),
    platform,
    handle,
    tailLimit: 20,
  });
  const { code, stdout, stderr } = await exec("claude", ["-p", "-"], prompt);
  if (code !== 0) throw new Error(`claude exit ${code}: ${stderr.trim()}`);
  const reply = stdout.trim();
  if (!reply) throw new Error("claude returned empty reply");
  return reply;
}
