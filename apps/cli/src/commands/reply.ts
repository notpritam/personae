// apps/cli/src/commands/reply.ts
// `personae reply <avatar> <platform> <handle> <text>` — POST to the local server's dm send route.

import { configPath } from "@personae/persona";
import { existsSync, readFileSync } from "node:fs";

interface RawCfg {
  preferences?: { backend_port?: number };
}

function port(): number {
  if (!existsSync(configPath())) return 7878;
  return (JSON.parse(readFileSync(configPath(), "utf8")) as RawCfg).preferences?.backend_port ?? 7878;
}

export async function reply(avatar: string, platform: string, handle: string, text: string): Promise<void> {
  const res = await fetch(`http://localhost:${port()}/avatars/${avatar}/dm/${platform}/send`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ handle, text }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: `status ${res.status}` }));
    console.error(`reply failed (${res.status}):`, body);
    process.exit(1);
  }
  const body = (await res.json()) as { ok: boolean; marker: string };
  console.log(`queued/sent. marker=${JSON.stringify(body.marker)}`);
}
