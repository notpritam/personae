// apps/server/src/routes/extension-pairing.ts
// HTTP endpoints for pairing the extension: GET/POST /extension/secret + /extension/rotate + /extension/status.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
import type { Hono } from "hono";
import { extensionSecretPath, workspaceRoot } from "@personae/persona";
import { generateSecret } from "@personae/extension-bridge";

async function readOrCreateSecret(): Promise<string> {
  await mkdir(workspaceRoot(), { recursive: true });
  const path = extensionSecretPath();
  if (existsSync(path)) return (await readFile(path, "utf8")).trim();
  const s = generateSecret();
  await writeFile(path, s + "\n", { mode: 0o600 });
  return s;
}

async function rotateSecret(): Promise<string> {
  const path = extensionSecretPath();
  await mkdir(dirname(path), { recursive: true });
  const s = generateSecret();
  await writeFile(path, s + "\n", { mode: 0o600 });
  return s;
}

export function mountExtensionPairing(app: Hono): void {
  app.get("/extension/secret", async (c) => c.json({ secret: await readOrCreateSecret() }));
  app.post("/extension/rotate", async (c) => c.json({ secret: await rotateSecret() }));
}

export interface ExtensionStatus {
  connected: boolean;
  paired_avatar: string | null;
}

export function mountExtensionStatus(app: Hono, getStatus: () => ExtensionStatus): void {
  app.get("/extension/status", (c) => c.json(getStatus()));
}
