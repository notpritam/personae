// apps/server/src/claude-replier.ts
// Builds a Claude prompt from persona+voice+chat tail and spawns the local `claude` CLI to generate a reply.

import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import type { Platform } from "@personae/types";
import { personaPath, readChatTail, voicePath } from "@personae/persona";

export type ExecFn = (
  cmd: string,
  args: string[],
  stdin: string,
) => Promise<{ code: number; stdout: string; stderr: string }>;

const defaultExec: ExecFn = (cmd, args, stdin) =>
  new Promise((resolve) => {
    const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    p.stdout.on("data", (d: Buffer) => {
      stdout += d.toString();
    });
    p.stderr.on("data", (d: Buffer) => {
      stderr += d.toString();
    });
    p.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    p.stdin.write(stdin);
    p.stdin.end();
  });

async function loadIfExists(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return "";
  }
}

async function buildPrompt(avatar: string, platform: Platform, handle: string): Promise<string> {
  const [persona, voice, tail] = await Promise.all([
    loadIfExists(personaPath(avatar)),
    loadIfExists(voicePath(avatar)),
    readChatTail(avatar, platform, handle, 20),
  ]);
  const transcript = tail.map((m) => `${m.dir === "in" ? "them" : "you"}: ${m.text}`).join("\n");
  return [
    "You are roleplaying as a character described below. Reply to the last incoming message.",
    "",
    "# Persona",
    persona || "(none)",
    "",
    "# Voice rules",
    voice || "(none)",
    "",
    "# Recent transcript",
    transcript,
    "",
    "Output ONLY the reply text, nothing else. One or two short sentences max. No quotes, no preamble.",
  ].join("\n");
}

export async function generateReply(
  avatar: string,
  platform: Platform,
  handle: string,
  opts: { exec?: ExecFn } = {},
): Promise<string> {
  const exec = opts.exec ?? defaultExec;
  const prompt = await buildPrompt(avatar, platform, handle);
  const { code, stdout, stderr } = await exec("claude", ["-p", "-"], prompt);
  if (code !== 0) throw new Error(`claude exit ${code}: ${stderr.trim()}`);
  const reply = stdout.trim();
  if (!reply) throw new Error("claude returned empty reply");
  return reply;
}
