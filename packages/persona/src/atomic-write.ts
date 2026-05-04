// packages/persona/src/atomic-write.ts
// Atomic file write via temp + fsync + rename. POSIX-atomic on the same filesystem.

import { open, rename, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";

export async function atomicWrite(target: string, content: string | Uint8Array): Promise<void> {
  const tmp = join(dirname(target), `.${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`);
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(tmp, "w", 0o644);
    if (typeof content === "string") {
      await handle.writeFile(content, "utf8");
    } else {
      await handle.writeFile(content);
    }
    await handle.sync();
    await handle.close();
    handle = undefined;
    await rename(tmp, target);
  } catch (err) {
    if (handle) await handle.close().catch(() => {});
    await unlink(tmp).catch(() => {});
    throw err;
  }
}
