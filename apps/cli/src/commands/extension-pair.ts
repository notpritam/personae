// apps/cli/src/commands/extension-pair.ts
// CLI: prints the extension shared secret (creating it on first call) and instructs the operator to paste it.

import { configPath, extensionSecretPath } from "@personae/persona";
import { readFileSync, existsSync } from "node:fs";

interface RawCfg {
  preferences?: { backend_port?: number };
}

export async function extensionPair(opts: { rotate?: boolean }): Promise<void> {
  const cfg = (existsSync(configPath()) ? JSON.parse(readFileSync(configPath(), "utf8")) : {}) as RawCfg;
  const port = cfg.preferences?.backend_port ?? 7878;
  const endpoint = opts.rotate ? "extension/rotate" : "extension/secret";
  const method = opts.rotate ? "POST" : "GET";
  const res = await fetch(`http://localhost:${port}/${endpoint}`, { method });
  if (!res.ok) {
    console.error("server not reachable on", port);
    process.exit(1);
  }
  const { secret } = (await res.json()) as { secret: string };
  console.warn("\nShared secret (paste into the extension popup):\n");
  console.warn("  " + secret + "\n");
  console.warn("Stored at:", extensionSecretPath());
}
