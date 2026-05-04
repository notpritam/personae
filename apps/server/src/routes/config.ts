// apps/server/src/routes/config.ts
// GET/PUT /config — reads/writes ~/.personae/config.json.

import { Hono } from "hono";
import { z } from "zod";
import { readConfig, writeConfig, type PersonaeConfig } from "../config.js";

const ConfigPatchSchema = z.object({
  api_keys: z
    .object({
      elevenlabs: z.string().nullable().optional(),
      replicate: z.string().nullable().optional(),
    })
    .optional(),
  preferences: z
    .object({
      hil_default: z.enum(["on", "off"]).optional(),
      backend_port: z.number().int().min(1024).max(65535).optional(),
    })
    .optional(),
  claude_code: z.object({ verified_at: z.string().nullable() }).optional(),
});

export const config = new Hono();
config.get("/", async (c) => c.json(await readConfig()));
config.put("/", async (c) => {
  const body = await c.req.json();
  const parsed = ConfigPatchSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const current = await readConfig();
  const merged: PersonaeConfig = {
    ...current,
    ...parsed.data,
    api_keys: { ...current.api_keys, ...parsed.data.api_keys },
    preferences: { ...current.preferences, ...parsed.data.preferences },
    claude_code: { ...current.claude_code, ...parsed.data.claude_code },
  } as PersonaeConfig;
  await writeConfig(merged);
  return c.json(merged);
});
