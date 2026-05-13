// apps/server/src/ig-handler.ts
// Inbound DM pipeline:
//   1. resolve identity → ensure a person record exists
//   2. append the inbound message to chat.jsonl
//   3. branch on opts.autoReply:
//      - true  → generate one reply via opts.replier, log it, push outbound
//      - false → generate 5 candidates via opts.candidatesFor, enqueue them
//                in the operator approvals queue. NO outbound is pushed
//                until the operator picks one in the dashboard.

import type { InboundDmMsg, OutboundReplyMsg } from "@personae/extension-bridge";
import type { Platform } from "@personae/types";
import {
  appendMessage,
  createPerson,
  enqueueApproval,
  resolveIdentity,
  type ApprovalCandidate,
} from "@personae/persona";

export interface InboundOpts {
  autoReply?: boolean;
  replier?: (avatar: string, platform: Platform, handle: string) => Promise<string>;
  pushOutbound?: (m: OutboundReplyMsg) => void;
  /** Generates 5 candidates when autoReply is false. The handler enqueues
   *  these for operator review instead of sending one. */
  candidatesFor?: (
    avatar: string,
    personId: string | null,
    inbound: InboundDmMsg,
  ) => Promise<ApprovalCandidate[]>;
}

const MARKER = "​"; // zero-width space — loop prevention

function snippet(s: string, max = 140): string {
  const trimmed = s.replace(/\s+/g, " ").trim();
  return trimmed.length <= max ? trimmed : trimmed.slice(0, max - 1) + "…";
}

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

  if (opts.autoReply === true) {
    if (!opts.replier || !opts.pushOutbound) return;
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
    return;
  }

  // auto_reply OFF — stage 5 candidates in the approvals queue. The operator
  // picks one in /approvals which then fires the outbound + training event.
  if (!opts.candidatesFor) return;
  const candidates = await opts.candidatesFor(avatarName, personId, dm);
  await enqueueApproval(avatarName, {
    platform,
    person_id: personId,
    sender_handle: dm.sender_handle,
    participant: dm.sender_display ?? dm.sender_handle,
    inbound_excerpt: snippet(dm.text),
    ...(dm.thread_url !== undefined ? { thread_url: dm.thread_url } : {}),
    candidates,
  });
}
