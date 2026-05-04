// apps/server/src/routes/memory.ts
// REST endpoints for the operator-authored character memory store.

import { Hono } from "hono";
import { z } from "zod";
import type { MemoryEntryInput } from "@personae/persona";
import { addMemoryEntry, deleteMemoryEntry, listMemory, updateMemoryEntry } from "@personae/persona";

const MemoryCategorySchema = z.enum([
  "personality",
  "preferences",
  "relationships",
  "backstory_beats",
  "skills",
  "fears",
  "goals",
  "other",
]);

const MemoryInputSchema = z.object({
  category: MemoryCategorySchema,
  key: z.string().min(1).max(100),
  value: z.string().min(1).max(1000),
  context: z.string().max(500).optional(),
  include_in_persona_md: z.boolean().optional(),
});

const MemoryPatchSchema = MemoryInputSchema.partial();

type MemoryInputDTO = z.infer<typeof MemoryInputSchema>;
type MemoryPatchDTO = z.infer<typeof MemoryPatchSchema>;

// `exactOptionalPropertyTypes: true` rejects explicit `undefined` values, so we
// must omit absent keys rather than spread the parsed object.
function toMemoryInput(dto: MemoryInputDTO): MemoryEntryInput {
  return {
    category: dto.category,
    key: dto.key,
    value: dto.value,
    ...(dto.context !== undefined ? { context: dto.context } : {}),
    ...(dto.include_in_persona_md !== undefined ? { include_in_persona_md: dto.include_in_persona_md } : {}),
  };
}

function toMemoryPatch(dto: MemoryPatchDTO): Partial<MemoryEntryInput> {
  return {
    ...(dto.category !== undefined ? { category: dto.category } : {}),
    ...(dto.key !== undefined ? { key: dto.key } : {}),
    ...(dto.value !== undefined ? { value: dto.value } : {}),
    ...(dto.context !== undefined ? { context: dto.context } : {}),
    ...(dto.include_in_persona_md !== undefined ? { include_in_persona_md: dto.include_in_persona_md } : {}),
  };
}

export const memory = new Hono<{ Variables: { avatarName: string } }>();

memory.get("/", async (c) => c.json(await listMemory(c.var.avatarName)));

memory.post("/", async (c) => {
  const body = await c.req.json();
  const v = MemoryInputSchema.safeParse(body);
  if (!v.success) return c.json({ error: v.error.flatten() }, 400);
  try {
    const created = await addMemoryEntry(c.var.avatarName, toMemoryInput(v.data));
    return c.json(created, 201);
  } catch (err) {
    return c.json({ error: String(err) }, 400);
  }
});

memory.patch("/:id", async (c) => {
  const body = await c.req.json();
  const v = MemoryPatchSchema.safeParse(body);
  if (!v.success) return c.json({ error: v.error.flatten() }, 400);
  try {
    const updated = await updateMemoryEntry(c.var.avatarName, c.req.param("id"), toMemoryPatch(v.data));
    return c.json(updated);
  } catch (err) {
    return c.json({ error: String(err) }, 404);
  }
});

memory.delete("/:id", async (c) => {
  try {
    await deleteMemoryEntry(c.var.avatarName, c.req.param("id"));
    return c.body(null, 204);
  } catch (err) {
    return c.json({ error: String(err) }, 404);
  }
});
