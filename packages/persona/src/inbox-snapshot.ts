// packages/persona/src/inbox-snapshot.ts
// Stores the latest scraped inbox snapshot per (avatar, platform). One file
// per snapshot — overwritten on each scrape. This is operator-facing state,
// not a canonical record (chat.jsonl is canonical for messages).

import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Platform } from "@personae/types";
import { atomicWrite } from "./atomic-write.js";
import { avatarDir } from "./workspace.js";

export interface InboxThreadEntry {
  thread_key: string;
  sender_name: string;
  snippet: string;
  last_activity_ts: string;
  avatar_url?: string | undefined;
  unread?: boolean | undefined;
}

export interface InboxSnapshot {
  schema_version: 1;
  platform: Platform;
  updated_at: string;
  threads: InboxThreadEntry[];
}

function snapshotPath(avatarName: string, platform: Platform): string {
  return join(avatarDir(avatarName), "scrape", `inbox_${platform}.json`);
}

export async function writeInboxSnapshot(
  avatarName: string,
  platform: Platform,
  threads: InboxThreadEntry[],
): Promise<void> {
  const path = snapshotPath(avatarName, platform);
  await mkdir(dirname(path), { recursive: true });
  const snap: InboxSnapshot = {
    schema_version: 1,
    platform,
    updated_at: new Date().toISOString(),
    threads,
  };
  await atomicWrite(path, JSON.stringify(snap, null, 2) + "\n");
}

export async function readInboxSnapshot(
  avatarName: string,
  platform: Platform,
): Promise<InboxSnapshot | null> {
  const path = snapshotPath(avatarName, platform);
  if (!existsSync(path)) return null;
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw) as InboxSnapshot;
}

export async function listAllInboxSnapshots(avatarName: string): Promise<InboxSnapshot[]> {
  // For now we only have IG; just try every platform we know about and
  // return non-null snapshots.
  const out: InboxSnapshot[] = [];
  for (const platform of ["instagram", "facebook", "whatsapp"] as const) {
    const snap = await readInboxSnapshot(avatarName, platform);
    if (snap) out.push(snap);
  }
  return out;
}
