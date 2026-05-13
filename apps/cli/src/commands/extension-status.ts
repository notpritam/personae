// apps/cli/src/commands/extension-status.ts
// CLI: pings the server for extension connection state.

import { configPath } from "@personae/persona";
import { readFileSync, existsSync } from "node:fs";

interface RawCfg {
  preferences?: { backend_port?: number };
}

export async function extensionStatus(): Promise<void> {
  const cfg = (existsSync(configPath()) ? JSON.parse(readFileSync(configPath(), "utf8")) : {}) as RawCfg;
  const port = cfg.preferences?.backend_port ?? 7878;
  const res = await fetch(`http://localhost:${port}/extension/status`).catch(() => null);
  if (!res) {
    console.error("server not reachable");
    process.exit(1);
  }
  if (!res.ok) {
    console.error(`server returned ${res.status}`);
    process.exit(1);
  }
  console.warn(await res.text());
}
