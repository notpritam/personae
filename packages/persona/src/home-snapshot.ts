// packages/persona/src/home-snapshot.ts
// Stores the latest scraped Business Suite Home snapshot per (avatar, platform).
// One file per snapshot — overwritten on each scrape. Operator-facing state,
// not a canonical record.

import { existsSync } from "node:fs";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { atomicWrite } from "./atomic-write.js";
import { avatarDir } from "./workspace.js";

export interface HomeProfile {
  handle: string;
  profile_image_url?: string | undefined;
  platform: string;
}

export interface HomeInsights {
  followers: number;
}

export interface HomeTodoComment {
  selected_item_id: string;
  thread_url: string;
  commenter_handle: string;
  comment_text: string;
  and_others_text?: string | undefined;
  timestamp_relative: string;
  post_thumbnail_url?: string | undefined;
}

export interface HomeTodos {
  unread_comments_total: number;
  comments: HomeTodoComment[];
}

export interface HomeRecentPost {
  content_id: string;
  caption?: string | undefined;
  posted_at_text?: string | undefined;
  posted_at?: string | null | undefined;
  thumbnail_url?: string | undefined;
  post_type: "post" | "reel" | "carousel";
  insights_url?: string | undefined;
}

export interface HomeSnapshotBody {
  platform: string;
  scraped_at: string;
  profile: HomeProfile;
  insights: HomeInsights;
  todos: HomeTodos;
  recent_posts: HomeRecentPost[];
}

export interface HomeSnapshot extends HomeSnapshotBody {
  schema_version: 1;
  updated_at: string;
}

function scrapeDir(avatarName: string): string {
  return join(avatarDir(avatarName), "scrape");
}

function snapshotPath(avatarName: string, platform: string): string {
  return join(scrapeDir(avatarName), `home_${platform}.json`);
}

export async function writeHomeSnapshot(
  avatarName: string,
  platform: string,
  body: HomeSnapshotBody,
): Promise<void> {
  const path = snapshotPath(avatarName, platform);
  await mkdir(dirname(path), { recursive: true });
  const snap: HomeSnapshot = {
    schema_version: 1,
    updated_at: new Date().toISOString(),
    ...body,
    platform,
  };
  await atomicWrite(path, JSON.stringify(snap, null, 2) + "\n");
}

export async function readHomeSnapshot(avatarName: string, platform: string): Promise<HomeSnapshot | null> {
  const path = snapshotPath(avatarName, platform);
  if (!existsSync(path)) return null;
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw) as HomeSnapshot;
}

export async function listAllHomeSnapshots(avatarName: string): Promise<HomeSnapshot[]> {
  const dir = scrapeDir(avatarName);
  if (!existsSync(dir)) return [];
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return [];
  }
  const out: HomeSnapshot[] = [];
  for (const name of entries) {
    if (!name.startsWith("home_") || !name.endsWith(".json")) continue;
    const platform = name.slice("home_".length, -".json".length);
    const snap = await readHomeSnapshot(avatarName, platform);
    if (snap) out.push(snap);
  }
  return out;
}
