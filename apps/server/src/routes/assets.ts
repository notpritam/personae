// apps/server/src/routes/assets.ts
// Image library — multipart upload, list, delete, and bytes-serving.

import { Hono } from "hono";
import { addAsset, deleteAsset, getAssetBytes, listAssets } from "@personae/persona";

const ALLOWED_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const VALID_CATEGORIES = new Set(["face", "full_body", "location", "activity", "other"]);

export const assets = new Hono<{ Variables: { avatarName: string } }>();

assets.get("/", async (c) => c.json(await listAssets(c.var.avatarName)));

assets.post("/", async (c) => {
  const form = await c.req.parseBody();
  const file = form["file"];
  const category = form["category"];
  const description = form["description"];
  if (!(file instanceof File)) {
    return c.json({ error: "file is required (multipart/form-data field 'file')" }, 400);
  }
  if (typeof category !== "string" || !VALID_CATEGORIES.has(category)) {
    return c.json({ error: "category required, one of: face/full_body/location/activity/other" }, 400);
  }
  if (!ALLOWED_MIMES.has(file.type)) {
    return c.json({ error: `mime ${file.type} not allowed; use image/jpeg|png|webp` }, 400);
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  try {
    const meta = await addAsset(c.var.avatarName, {
      originalFilename: file.name,
      mimeType: file.type as "image/jpeg" | "image/png" | "image/webp",
      bytes,
      category: category as "face" | "full_body" | "location" | "activity" | "other",
      ...(typeof description === "string" && description.length > 0 ? { description } : {}),
    });
    return c.json(meta, 201);
  } catch (err) {
    return c.json({ error: String(err) }, 400);
  }
});

assets.delete("/:id", async (c) => {
  try {
    await deleteAsset(c.var.avatarName, c.req.param("id"));
    return c.body(null, 204);
  } catch (err) {
    return c.json({ error: String(err) }, 404);
  }
});

// Serves the actual image bytes — used by <img src> in the frontend.
assets.get("/:id/bytes", async (c) => {
  const result = await getAssetBytes(c.var.avatarName, c.req.param("id"));
  if (result === null) return c.body(null, 404);
  return new Response(result.bytes, { headers: { "content-type": result.mimeType } });
});
