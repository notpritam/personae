// packages/persona/src/inbox-scrape.ts
// Persists scraped inbox lists and per-thread message logs from the browser
// extension. Inbox lists are overwritten per (avatar, platform) scrape pass.
// Thread message logs are append-only JSONL keyed by (platform, thread_key),
// deduped on message_id so repeated scrapes don't duplicate rows.

import { existsSync } from "node:fs";
import { mkdir, readFile, appendFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { atomicWrite } from "./atomic-write.js";
import { avatarDir } from "./workspace.js";

export interface ScrapedInboxThreadEntry {
  thread_key: string;
  sender_name: string;
  snippet: string;
  last_activity_ts: string;
  avatar_url?: string | undefined;
  unread?: boolean | undefined;
}

export interface InboxList {
  schema_version: 1;
  platform: string;
  updated_at: string;
  threads: ScrapedInboxThreadEntry[];
}

export interface ScrapedThreadMessage {
  message_id: string;
  dir: "in" | "out";
  text: string;
  ts_label?: string | undefined;
}

export interface ScrapedThreadMeta {
  participant_name: string;
  participant_avatar_url?: string | undefined;
  last_updated: string;
}

export interface ScrapedThreadDoc {
  meta: ScrapedThreadMeta;
  messages: ScrapedThreadMessage[];
}

const KNOWN_PLATFORMS = ["instagram"] as const;

function scrapeDir(avatarName: string): string {
  return join(avatarDir(avatarName), "scrape");
}

function inboxListPath(avatarName: string, platform: string): string {
  return join(scrapeDir(avatarName), `inbox_${platform}.json`);
}

function threadsDir(avatarName: string): string {
  return join(scrapeDir(avatarName), "threads");
}

function safeKey(value: string): string {
  return value.toLowerCase().replaceAll(/[^a-z0-9_-]/g, "_");
}

function threadJsonlPath(avatarName: string, platform: string, threadKey: string): string {
  return join(threadsDir(avatarName), `${platform}_${safeKey(threadKey)}.jsonl`);
}

function threadMetaPath(avatarName: string, platform: string, threadKey: string): string {
  return join(threadsDir(avatarName), `${platform}_${safeKey(threadKey)}.meta.json`);
}

export async function writeInboxList(
  avatarName: string,
  platform: string,
  threads: ScrapedInboxThreadEntry[],
): Promise<void> {
  const path = inboxListPath(avatarName, platform);
  await mkdir(dirname(path), { recursive: true });
  const doc: InboxList = {
    schema_version: 1,
    platform,
    updated_at: new Date().toISOString(),
    threads,
  };
  await atomicWrite(path, JSON.stringify(doc, null, 2) + "\n");
}

export async function readInboxList(avatarName: string, platform: string): Promise<InboxList | null> {
  const path = inboxListPath(avatarName, platform);
  if (!existsSync(path)) return null;
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw) as InboxList;
}

export async function listAllInboxLists(avatarName: string): Promise<InboxList[]> {
  const out: InboxList[] = [];
  for (const platform of KNOWN_PLATFORMS) {
    const doc = await readInboxList(avatarName, platform);
    if (doc) out.push(doc);
  }
  return out;
}

async function readExistingMessageIds(path: string): Promise<Set<string>> {
  const ids = new Set<string>();
  if (!existsSync(path)) return ids;
  const raw = await readFile(path, "utf8");
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed) as { message_id?: unknown };
      if (typeof obj.message_id === "string") ids.add(obj.message_id);
    } catch {
      // skip corrupt lines
    }
  }
  return ids;
}

export async function appendThreadMessages(
  avatarName: string,
  platform: string,
  threadKey: string,
  participantName: string,
  participantAvatarUrl: string | undefined,
  messages: ScrapedThreadMessage[],
): Promise<void> {
  const jsonlPath = threadJsonlPath(avatarName, platform, threadKey);
  const metaPath = threadMetaPath(avatarName, platform, threadKey);
  await mkdir(dirname(jsonlPath), { recursive: true });

  const existing = await readExistingMessageIds(jsonlPath);
  const toAppend: string[] = [];
  for (const msg of messages) {
    if (existing.has(msg.message_id)) continue;
    existing.add(msg.message_id);
    toAppend.push(JSON.stringify(msg));
  }
  if (toAppend.length > 0) {
    await appendFile(jsonlPath, toAppend.join("\n") + "\n", "utf8");
  }

  const meta: ScrapedThreadMeta = {
    participant_name: participantName,
    participant_avatar_url: participantAvatarUrl,
    last_updated: new Date().toISOString(),
  };
  await atomicWrite(metaPath, JSON.stringify(meta, null, 2) + "\n");
}

export async function readThreadMessages(
  avatarName: string,
  platform: string,
  threadKey: string,
): Promise<ScrapedThreadDoc | null> {
  const jsonlPath = threadJsonlPath(avatarName, platform, threadKey);
  const metaPath = threadMetaPath(avatarName, platform, threadKey);
  if (!existsSync(metaPath)) return null;
  const metaRaw = await readFile(metaPath, "utf8");
  const meta = JSON.parse(metaRaw) as ScrapedThreadMeta;

  const messages: ScrapedThreadMessage[] = [];
  if (existsSync(jsonlPath)) {
    const raw = await readFile(jsonlPath, "utf8");
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        messages.push(JSON.parse(trimmed) as ScrapedThreadMessage);
      } catch {
        // skip corrupt lines
      }
    }
  }
  return { meta, messages };
}
