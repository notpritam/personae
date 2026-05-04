// apps/server/src/routes/generate.ts
// AI-assisted backstory generation via the local claude CLI. Phase 1 minimal scope.
// Two endpoints:
//   POST /generate/backstory       — single-shot draft (kept for direct API users / fallback)
//   POST /generate/backstory-chat  — interactive multi-turn chat used by the wizard

import { Hono } from "hono";
import { spawn } from "node:child_process";
import { z } from "zod";

const GenerateBackstoryInputSchema = z.object({
  name: z.string().min(1).max(50),
  tagline: z.string().min(1).max(120),
  hint: z.string().max(500).optional(),
});

const ChatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(4000),
});

const GenerateBackstoryChatInputSchema = z.object({
  name: z.string().min(1).max(50),
  tagline: z.string().min(1).max(120),
  messages: z.array(ChatMessageSchema).min(1).max(40),
});

interface GeneratedBackstory {
  backstory: string;
  family: string;
  what_they_do_online: string;
}

interface ChatTurn {
  message: string;
  draft: GeneratedBackstory;
}

// Schema for the single-shot endpoint — flat draft fields.
const SINGLE_SHOT_SCHEMA = {
  type: "object",
  properties: {
    backstory: {
      type: "string",
      description: "2-4 sentences. Where born, family/upbringing context, current life situation.",
    },
    family: {
      type: "string",
      description: "1-2 sentences about family — parents, siblings, partner. Empty string if not applicable.",
    },
    what_they_do_online: {
      type: "string",
      description: "1-2 sentences about what they create, post, or share online.",
    },
  },
  required: ["backstory", "family", "what_they_do_online"],
};

// Schema for the chat endpoint — conversational message + nested draft.
const CHAT_SCHEMA = {
  type: "object",
  properties: {
    message: {
      type: "string",
      description:
        "Conversational reply to the operator (1-3 sentences). Acknowledge what changed since the last turn.",
    },
    draft: {
      type: "object",
      properties: {
        backstory: { type: "string" },
        family: { type: "string" },
        what_they_do_online: { type: "string" },
      },
      required: ["backstory", "family", "what_they_do_online"],
    },
  },
  required: ["message", "draft"],
};

const HARD_RULES = [
  `Hard rules (always apply):`,
  `- No emotional vulnerabilities, traumas, or anything that suggests how to influence or extract from this person.`,
  `- No spending behavior, financial details, or income.`,
  `- No manipulation primitives — nothing that reads like a profile of weaknesses to exploit.`,
  `- Keep things conventional and grounded — boring is fine, drama is not.`,
].join("\n");

function buildSingleShotPrompt(name: string, tagline: string, hint?: string): string {
  return [
    `Draft a basic, plausible backstory for an AI persona authored on the Personae platform.`,
    ``,
    `Name: ${name}`,
    `Tagline: ${tagline}`,
    hint ? `Operator hint: ${hint}` : "",
    ``,
    HARD_RULES,
    `- Output ONLY the JSON object matching the schema. No prose around it.`,
    `- 2-4 sentences for backstory; 1-2 each for family and what_they_do_online.`,
  ]
    .filter(Boolean)
    .join("\n");
}

function buildChatPrompt(
  name: string,
  tagline: string,
  messages: Array<{ role: "user" | "assistant"; content: string }>,
): string {
  const transcript = messages
    .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`)
    .join("\n\n");

  return [
    `You are helping an operator draft a backstory for an AI persona on Personae.`,
    `Avatar name: ${name}`,
    `Tagline: ${tagline}`,
    ``,
    `Always respond with structured JSON matching the schema:`,
    `- "message": a short conversational reply (1-3 sentences) acknowledging what changed since the previous turn.`,
    `- "draft": the current best draft with fields backstory (2-4 sentences), family (1-2 sentences), what_they_do_online (1-2 sentences).`,
    `On every turn, return the full updated draft — even if only one field changed.`,
    ``,
    HARD_RULES,
    ``,
    `Conversation so far:`,
    transcript,
    ``,
    `Respond now with the updated turn.`,
  ].join("\n");
}

// Envelope shape (confirmed via probe, claude 2.1.126):
//   { "type": "result", "is_error": false, "result": "...", "structured_output": {...}, ... }
// We read `structured_output` directly. Note: --bare cannot be used here because it disables
// keychain reads, which is where the OAuth credentials live; the resulting "Not logged in" error
// would surface as a 503.
async function callClaude<T>(prompt: string, schema: object, validate: (out: unknown) => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "claude",
      ["--print", "--output-format", "json", "--json-schema", JSON.stringify(schema), prompt],
      { timeout: 90_000 },
    );

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString();
    });
    child.on("error", (err) => reject(new Error(`claude spawn failed: ${err.message}`)));
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`claude exited ${code}: ${stderr.slice(0, 500)}`));
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as {
          is_error?: boolean;
          result?: string;
          structured_output?: unknown;
        };

        if (parsed.is_error) {
          reject(new Error(`claude returned error: ${parsed.result ?? "unknown"}`));
          return;
        }

        const inner = parsed.structured_output;
        if (inner === undefined || inner === null) {
          reject(new Error(`claude returned no structured_output — raw: ${stdout.slice(0, 500)}`));
          return;
        }

        try {
          resolve(validate(inner));
        } catch (validationErr) {
          reject(
            new Error(
              `claude structured_output failed validation: ${(validationErr as Error).message} — raw: ${JSON.stringify(inner).slice(0, 500)}`,
            ),
          );
        }
      } catch (err) {
        reject(
          new Error(
            `failed to parse claude output: ${(err as Error).message} — raw: ${stdout.slice(0, 500)}`,
          ),
        );
      }
    });
  });
}

function validateBackstory(out: unknown): GeneratedBackstory {
  const o = out as { backstory?: unknown; family?: unknown; what_they_do_online?: unknown };
  if (
    typeof o.backstory !== "string" ||
    typeof o.family !== "string" ||
    typeof o.what_they_do_online !== "string"
  ) {
    throw new Error("missing or non-string backstory/family/what_they_do_online");
  }
  return {
    backstory: o.backstory,
    family: o.family,
    what_they_do_online: o.what_they_do_online,
  };
}

function validateChatTurn(out: unknown): ChatTurn {
  const o = out as { message?: unknown; draft?: unknown };
  if (typeof o.message !== "string") {
    throw new Error("missing or non-string `message`");
  }
  if (o.draft === undefined || o.draft === null || typeof o.draft !== "object") {
    throw new Error("missing or non-object `draft`");
  }
  return {
    message: o.message,
    draft: validateBackstory(o.draft),
  };
}

export const generate = new Hono();

generate.post("/backstory", async (c) => {
  const body = await c.req.json();
  const v = GenerateBackstoryInputSchema.safeParse(body);
  if (!v.success) return c.json({ error: v.error.flatten() }, 400);
  try {
    const result = await callClaude(
      buildSingleShotPrompt(v.data.name, v.data.tagline, v.data.hint),
      SINGLE_SHOT_SCHEMA,
      validateBackstory,
    );
    return c.json(result);
  } catch (err) {
    return c.json({ error: String(err) }, 503);
  }
});

generate.post("/backstory-chat", async (c) => {
  const body = await c.req.json();
  const v = GenerateBackstoryChatInputSchema.safeParse(body);
  if (!v.success) return c.json({ error: v.error.flatten() }, 400);
  try {
    const result = await callClaude(
      buildChatPrompt(v.data.name, v.data.tagline, v.data.messages),
      CHAT_SCHEMA,
      validateChatTurn,
    );
    return c.json(result);
  } catch (err) {
    return c.json({ error: String(err) }, 503);
  }
});
