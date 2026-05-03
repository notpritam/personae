// apps/server/src/schema.ts
// Drizzle table definitions for SQLite. Phase 1 only has `avatars`; later phases add more.

import { sqliteTable, text } from "drizzle-orm/sqlite-core";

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
