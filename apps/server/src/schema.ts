// apps/server/src/schema.ts
// Drizzle table definitions for SQLite. Phase 1 only has `avatars`; later phases add more.

import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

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
