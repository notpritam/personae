// apps/server/src/routes/posts.ts
// Post drafts — SQLite-backed. Mounted twice: /avatars/:name/posts (per-avatar)
// and /posts (cross-avatar).

import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db.js";
import { posts as postsTable } from "../schema.js";

const PostInputSchema = z.object({
  asset_id: z.string().nullable().optional(),
  caption: z.string().max(3000).optional(),
  status: z.enum(["draft", "queued", "posted", "discarded"]).optional(),
});

const PostPatchSchema = PostInputSchema;

// Per-avatar router (mounted at /avatars/:name/posts via parent middleware that sets avatarName).
export const avatarPosts = new Hono<{ Variables: { avatarName: string } }>();

avatarPosts.get("/", async (c) => {
  const rows = await db().select().from(postsTable).where(eq(postsTable.avatar_id, c.var.avatarName));
  return c.json(rows);
});

avatarPosts.post("/", async (c) => {
  const body = await c.req.json();
  const v = PostInputSchema.safeParse(body);
  if (!v.success) return c.json({ error: v.error.flatten() }, 400);
  // exactOptionalPropertyTypes: build the values object explicitly so optional
  // columns (asset_id) are either set or absent — never explicit `undefined`.
  const values = {
    avatar_id: c.var.avatarName,
    asset_id: v.data.asset_id ?? null,
    caption: v.data.caption ?? "",
    status: v.data.status ?? "draft",
    created_at: new Date().toISOString(),
  };
  const [created] = await db().insert(postsTable).values(values).returning();
  return c.json(created, 201);
});

avatarPosts.patch("/:id", async (c) => {
  const body = await c.req.json();
  const v = PostPatchSchema.safeParse(body);
  if (!v.success) return c.json({ error: v.error.flatten() }, 400);
  const id = Number.parseInt(c.req.param("id"), 10);
  if (Number.isNaN(id)) return c.json({ error: "invalid post id" }, 400);
  // Build a sparse update object — omit undefined fields so we don't blank
  // existing values, and avoid `exactOptionalPropertyTypes` violations.
  const patch: Record<string, string | null> = {};
  if (v.data.asset_id !== undefined) patch["asset_id"] = v.data.asset_id;
  if (v.data.caption !== undefined) patch["caption"] = v.data.caption;
  if (v.data.status !== undefined) patch["status"] = v.data.status;
  const [updated] = await db()
    .update(postsTable)
    .set(patch)
    .where(and(eq(postsTable.id, id), eq(postsTable.avatar_id, c.var.avatarName)))
    .returning();
  if (!updated) return c.json({ error: "post not found" }, 404);
  return c.json(updated);
});

avatarPosts.delete("/:id", async (c) => {
  const id = Number.parseInt(c.req.param("id"), 10);
  if (Number.isNaN(id)) return c.json({ error: "invalid post id" }, 400);
  const result = await db()
    .delete(postsTable)
    .where(and(eq(postsTable.id, id), eq(postsTable.avatar_id, c.var.avatarName)))
    .returning();
  if (result.length === 0) return c.json({ error: "post not found" }, 404);
  return c.body(null, 204);
});

// Cross-avatar drafts list (mounted at /posts).
export const allPosts = new Hono();

allPosts.get("/", async (c) => {
  const status = c.req.query("status");
  const rows = status
    ? await db().select().from(postsTable).where(eq(postsTable.status, status))
    : await db().select().from(postsTable);
  return c.json(rows);
});
