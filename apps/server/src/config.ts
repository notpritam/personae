// apps/server/src/config.ts
// Reads/writes ~/.personae/config.json. API keys stored at rest in plaintext for v1
// (Phase 1 stub; OS keychain integration deferred to a later phase).

import { configPath } from "@personae/persona";
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";

export interface ExtensionConfig {
  paired_avatar: string;
  auto_reply: boolean;
}

export interface PersonaeConfig {
  schema_version: number;
  api_keys: { elevenlabs: string | null; replicate: string | null };
  preferences: { hil_default: "on" | "off"; backend_port: number };
  claude_code: { verified_at: string | null };
  extension?: ExtensionConfig;
}

const DEFAULT_CONFIG: PersonaeConfig = {
  schema_version: 1,
  api_keys: { elevenlabs: null, replicate: null },
  preferences: { hil_default: "on", backend_port: 7878 },
  claude_code: { verified_at: null },
};

export async function readConfig(): Promise<PersonaeConfig> {
  if (!existsSync(configPath())) return DEFAULT_CONFIG;
  const raw = await readFile(configPath(), "utf8");
  return JSON.parse(raw);
}

export async function writeConfig(cfg: PersonaeConfig): Promise<void> {
  await writeFile(configPath(), JSON.stringify(cfg, null, 2) + "\n");
}
