// apps/server/src/routes/avatars.ts
// REST endpoints for avatar CRUD. Delegates to @personae/persona for disk operations.

import { Hono } from "hono";
import { createAvatar, listAvatars, readAvatar, updateAvatar, validatePersonaInput } from "@personae/persona";
import type { PersonaInput } from "@personae/types";

export const avatars = new Hono();

avatars.get("/", async (c) => c.json(await listAvatars()));

avatars.post("/", async (c) => {
  const body = await c.req.json();
  const v = validatePersonaInput(body);
  if (!v.success) return c.json({ error: v.error.flatten() }, 400);
  try {
    const created = await createAvatar(v.data as PersonaInput);
    return c.json(created, 201);
  } catch (err) {
    return c.json({ error: String(err) }, 409);
  }
});

avatars.get("/:name", async (c) => {
  try {
    const bundle = await readAvatar(c.req.param("name"));
    return c.json(bundle);
  } catch (err) {
    return c.json({ error: String(err) }, 404);
  }
});

avatars.patch("/:name", async (c) => {
  const body = await c.req.json();
  try {
    const updated = await updateAvatar(c.req.param("name"), body);
    return c.json(updated);
  } catch (err) {
    return c.json({ error: String(err) }, 404);
  }
});
