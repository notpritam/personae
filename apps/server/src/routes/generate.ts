// apps/server/src/routes/generate.ts
// AI-assisted backstory generation via the local claude CLI. Phase 1 minimal scope.

import { Hono } from "hono";
import { spawn } from "node:child_process";
import { z } from "zod";

const GenerateBackstoryInputSchema = z.object({
  name: z.string().min(1).max(50),
  tagline: z.string().min(1).max(120),
  hint: z.string().max(500).optional(),
});

interface GeneratedBackstory {
  backstory: string;
  family: string;
  what_they_do_online: string;
}

const SCHEMA = {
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

function buildPrompt(name: string, tagline: string, hint?: string): string {
  return [
    `Draft a basic, plausible backstory for an AI persona authored on the Personae platform.`,
    ``,
    `Name: ${name}`,
    `Tagline: ${tagline}`,
    hint ? `Operator hint: ${hint}` : "",
    ``,
    `Hard constraints:`,
    `- Output ONLY the JSON object matching the schema. No prose around it.`,
    `- Do NOT include emotional vulnerabilities, financial situation, or anything that suggests how to influence or extract from this person.`,
    `- Keep it conventional — boring is fine, drama is not.`,
    `- 2-4 sentences for backstory; 1-2 each for family and what_they_do_online.`,
  ]
    .filter(Boolean)
    .join("\n");
}

// Envelope shape (confirmed via probe, claude 2.1.126):
//   {
//     "type": "result",
//     "subtype": "success",
//     "is_error": false,
//     "result": "<prose summary, NOT the schema content>",
//     "structured_output": { ...matches SCHEMA },
//     ...
//   }
// We read `structured_output` directly. Note: --bare cannot be used here because it disables
// keychain reads, which is where the OAuth credentials live; the resulting "Not logged in" error
// would surface as a 503.
async function callClaude(prompt: string): Promise<GeneratedBackstory> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "claude",
      ["--print", "--output-format", "json", "--json-schema", JSON.stringify(SCHEMA), prompt],
      { timeout: 60_000 },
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
          structured_output?: { backstory?: unknown; family?: unknown; what_they_do_online?: unknown };
        };

        if (parsed.is_error) {
          reject(new Error(`claude returned error: ${parsed.result ?? "unknown"}`));
          return;
        }

        const inner = parsed.structured_output;
        if (
          !inner ||
          typeof inner.backstory !== "string" ||
          typeof inner.family !== "string" ||
          typeof inner.what_they_do_online !== "string"
        ) {
          reject(new Error(`unexpected claude output shape: ${stdout.slice(0, 500)}`));
          return;
        }

        resolve({
          backstory: inner.backstory,
          family: inner.family,
          what_they_do_online: inner.what_they_do_online,
        });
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

export const generate = new Hono();

generate.post("/backstory", async (c) => {
  const body = await c.req.json();
  const v = GenerateBackstoryInputSchema.safeParse(body);
  if (!v.success) return c.json({ error: v.error.flatten() }, 400);
  try {
    const result = await callClaude(buildPrompt(v.data.name, v.data.tagline, v.data.hint));
    return c.json(result);
  } catch (err) {
    return c.json({ error: String(err) }, 503);
  }
});
