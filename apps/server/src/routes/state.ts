// apps/server/src/routes/state.ts
// GET/PUT /avatars/:name/state — single-document state.

import { Hono } from "hono";
import { z } from "zod";
import type { StatePatch } from "@personae/persona";
import { readState, updateState } from "@personae/persona";

const StatePatchSchema = z.object({
  mood: z.string().max(200).nullable().optional(),
  activity: z.string().max(200).nullable().optional(),
  location: z.string().max(200).nullable().optional(),
});

type StatePatchDTO = z.infer<typeof StatePatchSchema>;

// `exactOptionalPropertyTypes: true` rejects explicit `undefined` values, so we
// must omit absent keys rather than spread the parsed object.
function toStatePatch(dto: StatePatchDTO): StatePatch {
  return {
    ...(dto.mood !== undefined ? { mood: dto.mood } : {}),
    ...(dto.activity !== undefined ? { activity: dto.activity } : {}),
    ...(dto.location !== undefined ? { location: dto.location } : {}),
  };
}

export const state = new Hono<{ Variables: { avatarName: string } }>();

state.get("/", async (c) => c.json(await readState(c.var.avatarName)));

state.put("/", async (c) => {
  const body = await c.req.json();
  const v = StatePatchSchema.safeParse(body);
  if (!v.success) return c.json({ error: v.error.flatten() }, 400);
  try {
    return c.json(await updateState(c.var.avatarName, toStatePatch(v.data)));
  } catch (err) {
    return c.json({ error: String(err) }, 400);
  }
});
