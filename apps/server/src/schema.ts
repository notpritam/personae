// apps/server/src/schema.ts
// Drizzle table definitions for SQLite. Phase 1 only has `avatars`; later phases add more.

import { sqliteTable, text, integer, primaryKey } from "drizzle-orm/sqlite-core";

export const avatars = sqliteTable("avatars", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  tagline: text("tagline").notNull(),
  timezone: text("timezone").notNull(),
  locale: text("locale").notNull(),
  paused: text("paused").notNull().default("0"),
  created_at: text("created_at").notNull(),
  updated_at: text("updated_at").notNull(),
});

export const posts = sqliteTable("posts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  avatar_id: text("avatar_id").notNull(),
  asset_id: text("asset_id"),
  caption: text("caption").notNull().default(""),
  status: text("status").notNull().default("draft"),
  created_at: text("created_at").notNull(),
  scheduled_at: text("scheduled_at"),
  posted_at: text("posted_at"),
});

export const identity_index = sqliteTable(
  "identity_index",
  {
    avatar_id: text("avatar_id").notNull(),
    platform: text("platform").notNull(),
    handle: text("handle").notNull(),
    person_id: text("person_id").notNull(),
    linked_at: text("linked_at").notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.avatar_id, t.platform, t.handle] }),
  }),
);

export const fan_index = sqliteTable(
  "fan_index",
  {
    avatar_id: text("avatar_id").notNull(),
    person_id: text("person_id").notNull(),
    display_name: text("display_name"),
    msg_count: integer("msg_count").notNull().default(0),
    last_seen: text("last_seen"),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.avatar_id, t.person_id] }),
  }),
);

export const schema_migrations = sqliteTable("schema_migrations", {
  file_pattern: text("file_pattern").notNull(),
  from_version: integer("from_version").notNull(),
  to_version: integer("to_version").notNull(),
  ran_at: text("ran_at").notNull(),
});
