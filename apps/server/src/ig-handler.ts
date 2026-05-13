// apps/server/src/ig-handler.ts
// Inbound DM pipeline: identity resolve → chat.jsonl append → optional Claude auto-reply.

import type { InboundDmMsg, OutboundReplyMsg } from "@personae/extension-bridge";
import type { Platform } from "@personae/types";
import { appendMessage, createPerson, resolveIdentity } from "@personae/persona";

export interface InboundOpts {
  autoReply?: boolean;
  replier?: (avatar: string, platform: Platform, handle: string) => Promise<string>;
  pushOutbound?: (m: OutboundReplyMsg) => void;
}

const MARKER = "​"; // zero-width space — loop prevention

export async function processInboundDM(
  avatarName: string,
  dm: InboundDmMsg,
  opts: InboundOpts = {},
): Promise<void> {
  const platform = dm.platform;
  let personId = await resolveIdentity(avatarName, platform, dm.sender_handle);
  if (!personId) {
    personId = await createPerson(avatarName, platform, dm.sender_handle);
  }
  await appendMessage(avatarName, platform, dm.sender_handle, {
    ts: new Date(dm.occurred_at_ms).toISOString(),
    dir: "in",
    text: dm.text,
    ...(dm.message_id !== undefined ? { message_id: dm.message_id } : {}),
  });

  if (!opts.autoReply || !opts.replier || !opts.pushOutbound) return;

  const text = await opts.replier(avatarName, platform, dm.sender_handle);
  await appendMessage(avatarName, platform, dm.sender_handle, {
    ts: new Date().toISOString(),
    dir: "out",
    text,
  });
  opts.pushOutbound({
    type: "outbound_reply",
    platform,
    thread_url: dm.thread_url,
    sender_handle: dm.sender_handle,
    text,
    marker: MARKER,
  });
}
