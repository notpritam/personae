// packages/persona/src/platform-thread.ts
// Per-(platform, handle) chat.jsonl + state.json CRUD. Append-only chat tail and
// single-document platform state (msg_count, last_seen, current_mood, last_topic).

import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Platform, PlatformState } from "@personae/types";
import { atomicWrite } from "./atomic-write.js";
import { platformChatPath, platformStatePath } from "./workspace.js";

export interface ThreadMessage {
  ts: string;
  dir: "in" | "out";
  text: string;
  via: Platform;
  draft_id?: string;
  message_id?: string;
  image_url?: string;
}

export interface ThreadStatePatch {
  current_mood?: string | null;
  last_topic?: string | null;
}

function defaultState(): PlatformState {
  return {
    schema_version: 1,
    last_seen: null,
    msg_count: 0,
    current_mood: null,
    last_topic: null,
  };
}

async function readChat(name: string, platform: Platform, handle: string): Promise<ThreadMessage[]> {
  const path = platformChatPath(name, platform, handle);
  if (!existsSync(path)) return [];
  const raw = await readFile(path, "utf8");
  return raw
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as ThreadMessage);
}

async function writeChat(
  name: string,
  platform: Platform,
  handle: string,
  messages: ThreadMessage[],
): Promise<void> {
  const path = platformChatPath(name, platform, handle);
  await mkdir(dirname(path), { recursive: true });
  const content = messages.map((m) => JSON.stringify(m)).join("\n") + (messages.length > 0 ? "\n" : "");
  await atomicWrite(path, content);
}

export async function readPlatformState(
  avatarName: string,
  platform: Platform,
  handle: string,
): Promise<PlatformState> {
  const path = platformStatePath(avatarName, platform, handle);
  if (!existsSync(path)) return defaultState();
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw) as PlatformState;
}

async function writePlatformState(
  avatarName: string,
  platform: Platform,
  handle: string,
  state: PlatformState,
): Promise<void> {
  const path = platformStatePath(avatarName, platform, handle);
  await mkdir(dirname(path), { recursive: true });
  await atomicWrite(path, JSON.stringify(state, null, 2) + "\n");
}

export async function appendMessage(
  avatarName: string,
  platform: Platform,
  handle: string,
  msg: Omit<ThreadMessage, "via"> & { via?: Platform },
): Promise<ThreadMessage> {
  const all = await readChat(avatarName, platform, handle);
  // Dedup gate: if this message_id is already in chat.jsonl, short-circuit.
  // The observer may replay visible bubbles on each attach; the server must be
  // idempotent. msg_count must NOT bump on dedup hit.
  if (msg.message_id !== undefined) {
    const existing = all.find((m) => m.message_id === msg.message_id);
    if (existing) return existing;
  }
  const finalMsg: ThreadMessage = {
    ts: msg.ts,
    dir: msg.dir,
    text: msg.text,
    via: msg.via ?? platform,
    ...(msg.draft_id !== undefined ? { draft_id: msg.draft_id } : {}),
    ...(msg.message_id !== undefined ? { message_id: msg.message_id } : {}),
    ...(msg.image_url !== undefined ? { image_url: msg.image_url } : {}),
  };
  await writeChat(avatarName, platform, handle, [...all, finalMsg]);
  const current = await readPlatformState(avatarName, platform, handle);
  const next: PlatformState = {
    schema_version: 1,
    last_seen: finalMsg.ts,
    msg_count: current.msg_count + 1,
    current_mood: current.current_mood,
    last_topic: current.last_topic,
  };
  await writePlatformState(avatarName, platform, handle, next);
  return finalMsg;
}

export async function countMessages(avatarName: string, platform: Platform, handle: string): Promise<number> {
  const path = platformChatPath(avatarName, platform, handle);
  if (!existsSync(path)) return 0;
  const raw = await readFile(path, "utf8");
  return raw.split("\n").filter((l) => l.length > 0).length;
}

export async function readChatTail(
  avatarName: string,
  platform: Platform,
  handle: string,
  n: number = 50,
): Promise<ThreadMessage[]> {
  const all = await readChat(avatarName, platform, handle);
  if (n >= all.length) return all;
  return all.slice(all.length - n);
}

export async function updatePlatformState(
  avatarName: string,
  platform: Platform,
  handle: string,
  patch: ThreadStatePatch,
): Promise<PlatformState> {
  const current = await readPlatformState(avatarName, platform, handle);
  const next: PlatformState = {
    schema_version: 1,
    last_seen: current.last_seen,
    msg_count: current.msg_count,
    current_mood: patch.current_mood !== undefined ? patch.current_mood : current.current_mood,
    last_topic: patch.last_topic !== undefined ? patch.last_topic : current.last_topic,
  };
  await writePlatformState(avatarName, platform, handle, next);
  return next;
}
