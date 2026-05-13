// apps/server/src/ig-handler.ts
// Inbound DM pipeline. Resolves or creates the person via identity layer; appends to per-platform chat.jsonl.

import type { InboundDmMsg } from "@personae/extension-bridge";
import { appendMessage, createPerson, resolveIdentity } from "@personae/persona";

export async function processInboundDM(avatarName: string, dm: InboundDmMsg): Promise<void> {
  const platform = dm.platform;
  let personId = await resolveIdentity(avatarName, platform, dm.sender_handle);
  if (!personId) {
    personId = await createPerson(avatarName, platform, dm.sender_handle);
  }
  await appendMessage(avatarName, platform, dm.sender_handle, {
    ts: new Date(dm.occurred_at_ms).toISOString(),
    dir: "in",
    text: dm.text,
  });
}
