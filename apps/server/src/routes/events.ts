// apps/server/src/routes/events.ts
// REST endpoints for the avatar timeline.

import { Hono } from "hono";
import { z } from "zod";
import type { EventInput } from "@personae/persona";
import { addEvent, deleteEvent, listEvents, updateEvent } from "@personae/persona";

const EventInputSchema = z.object({
  date: z.string().min(1),
  title: z.string().min(1).max(120),
  description: z.string().max(2000).optional(),
  location: z.string().max(200).optional(),
  asset_id: z.string().optional(),
  mood_at_time: z.string().max(100).optional(),
  include_in_persona_md: z.boolean().optional(),
});

const EventPatchSchema = EventInputSchema.partial();

type EventInputDTO = z.infer<typeof EventInputSchema>;
type EventPatchDTO = z.infer<typeof EventPatchSchema>;

// `exactOptionalPropertyTypes: true` rejects explicit `undefined` values, so we
// must omit absent keys rather than spread the parsed object.
function toEventInput(dto: EventInputDTO): EventInput {
  return {
    date: dto.date,
    title: dto.title,
    ...(dto.description !== undefined ? { description: dto.description } : {}),
    ...(dto.location !== undefined ? { location: dto.location } : {}),
    ...(dto.asset_id !== undefined ? { asset_id: dto.asset_id } : {}),
    ...(dto.mood_at_time !== undefined ? { mood_at_time: dto.mood_at_time } : {}),
    ...(dto.include_in_persona_md !== undefined ? { include_in_persona_md: dto.include_in_persona_md } : {}),
  };
}

function toEventPatch(dto: EventPatchDTO): Partial<EventInput> {
  return {
    ...(dto.date !== undefined ? { date: dto.date } : {}),
    ...(dto.title !== undefined ? { title: dto.title } : {}),
    ...(dto.description !== undefined ? { description: dto.description } : {}),
    ...(dto.location !== undefined ? { location: dto.location } : {}),
    ...(dto.asset_id !== undefined ? { asset_id: dto.asset_id } : {}),
    ...(dto.mood_at_time !== undefined ? { mood_at_time: dto.mood_at_time } : {}),
    ...(dto.include_in_persona_md !== undefined ? { include_in_persona_md: dto.include_in_persona_md } : {}),
  };
}

export const events = new Hono<{ Variables: { avatarName: string } }>();

events.get("/", async (c) => c.json(await listEvents(c.var.avatarName)));

events.post("/", async (c) => {
  const body = await c.req.json();
  const v = EventInputSchema.safeParse(body);
  if (!v.success) return c.json({ error: v.error.flatten() }, 400);
  try {
    const created = await addEvent(c.var.avatarName, toEventInput(v.data));
    return c.json(created, 201);
  } catch (err) {
    return c.json({ error: String(err) }, 400);
  }
});

events.patch("/:id", async (c) => {
  const body = await c.req.json();
  const v = EventPatchSchema.safeParse(body);
  if (!v.success) return c.json({ error: v.error.flatten() }, 400);
  try {
    const updated = await updateEvent(c.var.avatarName, c.req.param("id"), toEventPatch(v.data));
    return c.json(updated);
  } catch (err) {
    return c.json({ error: String(err) }, 404);
  }
});

events.delete("/:id", async (c) => {
  try {
    await deleteEvent(c.var.avatarName, c.req.param("id"));
    return c.body(null, 204);
  } catch (err) {
    return c.json({ error: String(err) }, 404);
  }
});
