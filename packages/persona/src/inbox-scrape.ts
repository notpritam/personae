// packages/persona/src/inbox-scrape.ts
// Persists scraped inbox lists and per-thread message logs from the browser
// extension. Inbox lists are overwritten per (avatar, platform) scrape pass.
// Thread message logs are append-only JSONL keyed by (platform, thread_key),
// deduped on message_id so repeated scrapes don't duplicate rows.

import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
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
  image_url?: string | undefined;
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

async function readExistingMessages(path: string): Promise<Map<string, ScrapedThreadMessage>> {
  const map = new Map<string, ScrapedThreadMessage>();
  if (!existsSync(path)) return map;
  const raw = await readFile(path, "utf8");
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed) as ScrapedThreadMessage;
      if (typeof obj.message_id === "string") map.set(obj.message_id, obj);
    } catch {
      // skip corrupt lines
    }
  }
  return map;
}

function messagesDiffer(a: ScrapedThreadMessage, b: ScrapedThreadMessage): boolean {
  return a.dir !== b.dir || a.text !== b.text || a.ts_label !== b.ts_label || a.image_url !== b.image_url;
}

export interface AppendThreadMessagesOptions {
  replace?: boolean;
}

export async function appendThreadMessages(
  avatarName: string,
  platform: string,
  threadKey: string,
  participantName: string,
  participantAvatarUrl: string | undefined,
  messages: ScrapedThreadMessage[],
  opts: AppendThreadMessagesOptions = {},
): Promise<void> {
  const jsonlPath = threadJsonlPath(avatarName, platform, threadKey);
  const metaPath = threadMetaPath(avatarName, platform, threadKey);
  await mkdir(dirname(jsonlPath), { recursive: true });

  // Replace mode: the caller is asserting `messages` is the authoritative
  // full content for this thread (e.g. chat-validator deep_rescrape). Wipe
  // the file completely. Cures cross-thread contamination accumulated by
  // earlier mis-classified scrapes.
  if (opts.replace === true) {
    const lines = messages.map((m) => JSON.stringify(m));
    await atomicWrite(jsonlPath, lines.length > 0 ? lines.join("\n") + "\n" : "");
    const meta: ScrapedThreadMeta = {
      participant_name: participantName,
      participant_avatar_url: participantAvatarUrl,
      last_updated: new Date().toISOString(),
    };
    await atomicWrite(metaPath, JSON.stringify(meta, null, 2) + "\n");
    return;
  }

  // Existing messages keyed by message_id, insertion order = existing
  // chronological order on disk.
  const existing = await readExistingMessages(jsonlPath);

  // Incoming order from the scraper is authoritative for the visible window
  // (DOM document order = chronological top-to-bottom). Rebuild the merged
  // sequence as:
  //   1. existing messages NOT in incoming  (older than incoming's window)
  //   2. incoming messages in their original order, using incoming's latest
  //      field values (dir / text / ts_label) for both new and overlapping ids
  // This preserves chronology when new messages append at the tail AND
  // self-heals when incoming carries a corrected direction for an entry that
  // had previously been persisted with the wrong direction.
  const incomingIds = new Set(messages.map((m) => m.message_id));
  const merged: ScrapedThreadMessage[] = [];
  for (const [id, msg] of existing) {
    if (!incomingIds.has(id)) merged.push(msg);
  }
  for (const msg of messages) {
    merged.push(msg);
  }

  // Decide whether the file actually needs to be rewritten. Compare merged
  // to existing by length + per-entry equality at the same index.
  const sameLength = merged.length === existing.size;
  let dirty = !sameLength;
  if (!dirty) {
    let i = 0;
    for (const old of existing.values()) {
      const next = merged[i];
      if (next === undefined || next.message_id !== old.message_id || messagesDiffer(next, old)) {
        dirty = true;
        break;
      }
      i++;
    }
  }

  if (dirty) {
    const lines = merged.map((m) => JSON.stringify(m));
    await atomicWrite(jsonlPath, lines.length > 0 ? lines.join("\n") + "\n" : "");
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
