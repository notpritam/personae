// packages/persona/src/validate.ts
// Zod schemas for persona / voice / flux inputs. Returns SafeParseResult.

import { z } from "zod";

export const PersonaInputSchema = z.object({
  name: z.string().min(1).max(50),
  tagline: z.string().min(1).max(120),
  born: z.string().min(1).max(200),
  family: z.string().max(500).optional(),
  what_they_do_online: z.string().max(500).optional(),
  forbidden_topics: z.array(z.string()).min(1, "At least one forbidden topic required"),
});

export const VoiceRulesSchema = z.object({
  schema_version: z.number().int().positive(),
  voice_id: z.string().optional(),
  casing: z.enum(["lowercase", "any"]).optional(),
  punctuation: z
    .object({
      no_period: z.boolean().optional(),
      no_semicolon: z.boolean().optional(),
      no_question_mark: z.boolean().optional(),
    })
    .optional(),
  emoji: z
    .object({
      max_per_message: z.number().int().nonnegative().optional(),
      allowed: z.array(z.string()).optional(),
      banned: z.array(z.string()).optional(),
    })
    .optional(),
  banned_phrases: z.array(z.string()).optional(),
  catchphrases: z
    .array(
      z.object({
        phrase: z.string(),
        max_per_day: z.number().int().positive().optional(),
        unrestricted: z.boolean().optional(),
      }),
    )
    .optional(),
  length: z
    .object({
      max_chars: z.number().int().positive().optional(),
      min_chars: z.number().int().nonnegative().optional(),
      max_sentences: z.number().int().positive().optional(),
    })
    .optional(),
});

export const FluxSettingSchema = z.object({
  promptTemplate: z.string().min(1),
  seedRange: z
    .tuple([z.number().int(), z.number().int()])
    .refine(([a, b]) => a <= b, { message: "seedRange must be [min, max] with min <= max" }),
});

export const FluxConfigSchema = z.object({
  schema_version: z.number().int().positive(),
  descriptors: z.array(z.string()).min(1),
  settings: z.record(z.string(), FluxSettingSchema),
  lora_path: z.string().nullable(),
});

export const validatePersonaInput = (input: unknown): ReturnType<typeof PersonaInputSchema.safeParse> =>
  PersonaInputSchema.safeParse(input);

export const validateVoiceRules = (input: unknown): ReturnType<typeof VoiceRulesSchema.safeParse> =>
  VoiceRulesSchema.safeParse(input);

export const validateFluxConfig = (input: unknown): ReturnType<typeof FluxConfigSchema.safeParse> =>
  FluxConfigSchema.safeParse(input);
