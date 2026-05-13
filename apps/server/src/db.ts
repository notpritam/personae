// apps/server/src/db.ts
// Drizzle + better-sqlite3 setup. Initializes ~/.personae/db.sqlite and runs schema migration.

import { dbPath, setIdentityDb } from "@personae/persona";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS avatars (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  tagline     TEXT NOT NULL,
  timezone    TEXT NOT NULL,
  locale      TEXT NOT NULL,
  paused      TEXT NOT NULL DEFAULT '0',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_avatars_name ON avatars(name);
CREATE TABLE IF NOT EXISTS posts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  avatar_id     TEXT NOT NULL,
  asset_id      TEXT,
  caption       TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'draft',
  created_at    TEXT NOT NULL,
  scheduled_at  TEXT,
  posted_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_posts_avatar_status ON posts(avatar_id, status);
CREATE TABLE IF NOT EXISTS identity_index (
  avatar_id  TEXT NOT NULL,
  platform   TEXT NOT NULL,
  handle     TEXT NOT NULL,
  person_id  TEXT NOT NULL,
  linked_at  TEXT NOT NULL,
  PRIMARY KEY (avatar_id, platform, handle)
);
CREATE INDEX IF NOT EXISTS idx_identity_person ON identity_index(avatar_id, person_id);

CREATE TABLE IF NOT EXISTS fan_index (
  avatar_id    TEXT NOT NULL,
  person_id    TEXT NOT NULL,
  display_name TEXT,
  msg_count    INTEGER NOT NULL DEFAULT 0,
  last_seen    TEXT,
  PRIMARY KEY (avatar_id, person_id)
);

CREATE TABLE IF NOT EXISTS schema_migrations (
  file_pattern TEXT NOT NULL,
  from_version INTEGER NOT NULL,
  to_version   INTEGER NOT NULL,
  ran_at       TEXT NOT NULL
);

-- P1 of the comments pipeline: queryable index over Instagram posts.
-- File source-of-truth lives at avatars/<a>/platforms/instagram/posts/<id>/metadata.json.
CREATE TABLE IF NOT EXISTS post_index (
  post_id              TEXT PRIMARY KEY,
  avatar_id            TEXT NOT NULL,
  platform             TEXT NOT NULL,
  post_url             TEXT,
  media_url            TEXT,
  thumbnail_url        TEXT,
  media_type           TEXT,
  caption              TEXT,
  posted_at_iso        TEXT,
  posted_at_utime      INTEGER,
  first_scraped_at     TEXT NOT NULL,
  last_scraped_at      TEXT NOT NULL,
  likes_count          INTEGER DEFAULT 0,
  comments_count       INTEGER DEFAULT 0,
  replied_count        INTEGER NOT NULL DEFAULT 0,
  dismissed_count      INTEGER NOT NULL DEFAULT 0,
  pending_count        INTEGER NOT NULL DEFAULT 0,
  has_operator_context INTEGER NOT NULL DEFAULT 0,
  is_sponsored         INTEGER NOT NULL DEFAULT 0,
  sponsor_brand        TEXT,
  archived             INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_post_avatar_posted ON post_index(avatar_id, posted_at_utime DESC);
CREATE INDEX IF NOT EXISTS idx_post_avatar_scraped ON post_index(avatar_id, last_scraped_at DESC);

-- Time-series of likes/comments counts per scrape pass. Drives engagement
-- charts on the post detail page (P6+).
CREATE TABLE IF NOT EXISTS post_stats_history (
  post_id        TEXT NOT NULL,
  scraped_at     TEXT NOT NULL,
  likes_count    INTEGER,
  comments_count INTEGER,
  PRIMARY KEY (post_id, scraped_at)
);

-- P2: One row per comment we've ever scraped. Lets us answer "how many
-- comments has this fan left across all posts" without walking every
-- comments.jsonl file.
CREATE TABLE IF NOT EXISTS comment_index (
  comment_id        TEXT PRIMARY KEY,
  post_id           TEXT NOT NULL,
  avatar_id         TEXT NOT NULL,
  person_id         TEXT,
  commenter_handle  TEXT NOT NULL,
  utime             INTEGER NOT NULL,
  text_preview      TEXT,
  likes_count       INTEGER NOT NULL DEFAULT 0,
  status            TEXT NOT NULL DEFAULT 'pending',
  first_seen_at     TEXT NOT NULL,
  last_seen_at      TEXT NOT NULL,
  replied_at        TEXT,
  approval_id       TEXT
);
CREATE INDEX IF NOT EXISTS idx_comment_post ON comment_index(post_id, utime DESC);
CREATE INDEX IF NOT EXISTS idx_comment_person ON comment_index(person_id);
CREATE INDEX IF NOT EXISTS idx_comment_status ON comment_index(avatar_id, status);

`;

// P2 additive column on the existing post_index table. SQLite has no
// `ADD COLUMN IF NOT EXISTS`, so we check pragma table_info and only ALTER
// when the column is missing.
function ensureMetaPostIdColumn(sqlite: Database.Database): void {
  type ColInfo = { name: string };
  const cols = sqlite.prepare("PRAGMA table_info(post_index)").all() as ColInfo[];
  if (cols.some((c) => c.name === "meta_post_id")) return;
  sqlite.exec("ALTER TABLE post_index ADD COLUMN meta_post_id TEXT");
}

let _db: ReturnType<typeof drizzle> | null = null;

export async function initDb(): Promise<ReturnType<typeof drizzle>> {
  if (_db) return _db;
  await mkdir(dirname(dbPath()), { recursive: true });
  const sqlite = new Database(dbPath());
  sqlite.pragma("journal_mode = WAL");
  sqlite.exec(SCHEMA_SQL);
  ensureMetaPostIdColumn(sqlite);
  setIdentityDb(sqlite);
  _db = drizzle(sqlite);
  return _db;
}

export function db(): ReturnType<typeof drizzle> {
  if (!_db) throw new Error("Database not initialized — call initDb() at startup");
  return _db;
}
