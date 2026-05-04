// apps/server/src/db.ts
// Drizzle + better-sqlite3 setup. Initializes ~/.personae/db.sqlite and runs schema migration.

import { dbPath } from "@personae/persona";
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
`;

let _db: ReturnType<typeof drizzle> | null = null;

export async function initDb(): Promise<ReturnType<typeof drizzle>> {
  if (_db) return _db;
  await mkdir(dirname(dbPath()), { recursive: true });
  const sqlite = new Database(dbPath());
  sqlite.pragma("journal_mode = WAL");
  sqlite.exec(SCHEMA_SQL);
  _db = drizzle(sqlite);
  return _db;
}

export function db(): ReturnType<typeof drizzle> {
  if (!_db) throw new Error("Database not initialized — call initDb() at startup");
  return _db;
}
