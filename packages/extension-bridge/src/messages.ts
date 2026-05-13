// packages/extension-bridge/src/messages.ts
// WS protocol message schemas. Discriminated union on `type`; parsed with zod.

import { z } from "zod";

// Runtime enum — covers all three Meta Business Suite channels.
// TypeScript assertion: this is a strict subset of @personae/types Platform union.
const Platform = z.enum(["instagram", "facebook", "whatsapp"]);

const Hello = z.object({ type: z.literal("hello"), client_id: z.string(), version: z.string() });
const Welcome = z.object({
  type: z.literal("welcome"),
  server_version: z.string(),
  paired_avatar: z.string(),
});
const Ping = z.object({ type: z.literal("ping") });
const Pong = z.object({ type: z.literal("pong") });

const InboundDM = z.object({
  type: z.literal("inbound_dm"),
  platform: Platform,
  thread_url: z.string(),
  sender_handle: z.string(),
  sender_display: z.string(),
  text: z.string(),
  marker_present: z.boolean(),
  occurred_at_ms: z.number(),
  message_id: z.string().optional(),
});

const OutboundReply = z.object({
  type: z.literal("outbound_reply"),
  platform: Platform,
  thread_url: z.string(),
  sender_handle: z.string(),
  text: z.string().min(1).max(2000),
  marker: z.string(),
});

const SendResult = z.object({
  type: z.literal("send_result"),
  platform: Platform,
  sender_handle: z.string(),
  ok: z.boolean(),
  error: z.string().optional(),
});

const InboxThreadEntry = z.object({
  thread_key: z.string(),
  sender_name: z.string(),
  snippet: z.string(),
  last_activity_ts: z.string(),
  avatar_url: z.string().optional(),
  unread: z.boolean().optional(),
});

const InboxSnapshot = z.object({
  type: z.literal("inbox_snapshot"),
  platform: Platform,
  threads: z.array(InboxThreadEntry),
});

export const WsMessageSchema = z.discriminatedUnion("type", [
  Hello,
  Welcome,
  Ping,
  Pong,
  InboundDM,
  OutboundReply,
  SendResult,
  InboxSnapshot,
]);

export type WsMessage = z.infer<typeof WsMessageSchema>;
export type InboundDmMsg = z.infer<typeof InboundDM>;
export type OutboundReplyMsg = z.infer<typeof OutboundReply>;
export type SendResultMsg = z.infer<typeof SendResult>;
export type InboxSnapshotMsg = z.infer<typeof InboxSnapshot>;
export type InboxThreadEntry = z.infer<typeof InboxThreadEntry>;

export function parseMessage(value: unknown): z.SafeParseReturnType<unknown, WsMessage> {
  return WsMessageSchema.safeParse(value);
}
