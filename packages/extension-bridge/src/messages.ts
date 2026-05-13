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
  /** When set with length ≥ 2, the reply is a burst of multiple short
   *  messages — extension types + submits each one with a small jittered
   *  delay between them. `text` is the joined preview for chat.jsonl /
   *  audit; the actual sendable list is `messages`. */
  messages: z.array(z.string().min(1).max(2000)).max(5).optional(),
  /** When true: after a successful send, click the thread header's "Move
   *  to Done" tick and close the worker tab. Lets operators clear a
   *  conversation off the active queue in one step. */
  mark_done: z.boolean().optional(),
  marker: z.string(),
});

const SendResult = z.object({
  type: z.literal("send_result"),
  platform: Platform,
  sender_handle: z.string(),
  ok: z.boolean(),
  error: z.string().optional(),
});

// Comment reply send. Different DOM target from DMs — lives in the
// comments-inbox monitor tab, not a per-thread worker tab. Carries
// commenter_handle + comment_utime so the content script can disambiguate
// when the same fan has commented multiple times on the post.
const OutboundCommentReply = z.object({
  type: z.literal("outbound_comment_reply"),
  meta_post_id: z.string(),
  /** The comment_id we hashed on the server — passed through for logging
   *  in send_result; not used by the content script for matching. */
  comment_id: z.string(),
  commenter_handle: z.string(),
  comment_utime: z.number(),
  text: z.string().min(1).max(2000),
  /** Multi-message bursts. When set with length ≥ 2, the sender types +
   *  submits each one with a jittered delay, anchoring each fragment with
   *  the same @-mention via Reply click on the same row. */
  messages: z.array(z.string().min(1).max(2000)).max(3).optional(),
  marker: z.string(),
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

const InboxListSnapshot = z.object({
  type: z.literal("inbox_list_snapshot"),
  platform: z.string(),
  scraped_at: z.string(),
  threads: z.array(InboxThreadEntry),
});

const ThreadMessage = z.object({
  message_id: z.string(),
  dir: z.enum(["in", "out"]),
  text: z.string(),
  ts_label: z.string().optional(),
  // Optional media — image_url is the bubble's embedded image (photo / reel
  // share thumbnail / sticker). Caller will set when found.
  image_url: z.string().optional(),
});

const ThreadMessages = z.object({
  type: z.literal("thread_messages"),
  platform: z.string(),
  scraped_at: z.string(),
  thread_key: z.string(),
  participant_name: z.string(),
  participant_avatar_url: z.string().optional(),
  messages: z.array(ThreadMessage),
  // When true, treat the messages array as the FULL authoritative content for
  // this thread — persistence layer should REPLACE the file rather than merge.
  // Used by chat-validator's deep_rescrape to wipe cross-thread contamination
  // accumulated from earlier mis-classified scrapes.
  replace: z.boolean().optional(),
});

const HomeRecentPost = z.object({
  content_id: z.string(),
  caption: z.string().optional(),
  posted_at_text: z.string().optional(),
  posted_at: z.string().nullable().optional(),
  thumbnail_url: z.string().optional(),
  post_type: z.enum(["post", "reel", "carousel"]),
  insights_url: z.string().optional(),
});

const HomeTodoComment = z.object({
  selected_item_id: z.string(),
  thread_url: z.string(),
  commenter_handle: z.string(),
  comment_text: z.string(),
  and_others_text: z.string().optional(),
  timestamp_relative: z.string(),
  post_thumbnail_url: z.string().optional(),
});

const HomeSnapshot = z.object({
  type: z.literal("home_snapshot"),
  platform: z.string(),
  scraped_at: z.string(),
  profile: z.object({
    handle: z.string(),
    profile_image_url: z.string().optional(),
    platform: z.string(),
  }),
  insights: z.object({ followers: z.number() }),
  todos: z.object({
    unread_comments_total: z.number(),
    comments: z.array(HomeTodoComment),
  }),
  recent_posts: z.array(HomeRecentPost),
});

const RefreshRequest = z.object({
  type: z.literal("refresh_request"),
  scope: z.enum(["all", "thread", "deep_thread", "post", "deep_post", "comments_inbox"]),
  /** For scope=thread/deep_thread, this is the DM thread_key (sender name).
   *  For scope=post/deep_post, this is Meta's selected_item_id for the post
   *  the operator wants re-scraped. Unset for scope=comments_inbox. */
  thread_key: z.string().optional(),
});

// Comments pipeline P1: post-list snapshot scraped from the IG comments
// inbox (business.facebook.com/latest/inbox/instagram). One row per post
// the crawler can see in the left rail. NO comments scraped here yet —
// that lands in P2 with a per-post worker tab.
const InstagramPostListEntry = z.object({
  /** Best-effort caption/title (e.g. "Instagram video" or actual caption). */
  caption: z.string(),
  /** Snippet from the BS row, e.g. "kym carruthers, Torkel Willy Greiner and 29 others commented". */
  commenter_preview: z.string().optional(),
  /** Unix seconds for the most recent activity timestamp (data-utime). */
  last_activity_utime: z.number().optional(),
  last_activity_text: z.string().optional(),
  thumbnail_url: z.string().optional(),
  /** Optional — only present when we can also resolve the post detail. */
  post_url: z.string().optional(),
  media_url: z.string().optional(),
  media_type: z.enum(["reel", "photo", "carousel", "video", "unknown"]).optional(),
  likes_count: z.number().optional(),
  comments_count: z.number().optional(),
  posted_at_text: z.string().optional(),
  posted_at_utime: z.number().optional(),
});

const InstagramPostsSnapshot = z.object({
  type: z.literal("instagram_posts_snapshot"),
  scraped_at: z.string(),
  posts: z.array(InstagramPostListEntry),
});

const InstagramCommentEntry = z.object({
  /** Instagram handle (e.g. "paulsilva1266") — what `@`-mentions point at. */
  commenter_handle: z.string(),
  /** Display name as rendered by BS. Often === handle on IG. */
  commenter_display: z.string(),
  commenter_avatar_url: z.string().optional(),
  text: z.string(),
  /** Unix seconds from <abbr class="livetimestamp" data-utime>. */
  utime: z.number(),
  ts_relative: z.string(),
  likes_count: z.number().default(0),
});

const InstagramPostDetailSnapshot = z.object({
  type: z.literal("instagram_post_detail_snapshot"),
  scraped_at: z.string(),
  /** Meta's stable id — captured from selected_item_id in the URL when the
   *  monitor clicks into the post. Lets us re-open the post directly. */
  meta_post_id: z.string(),
  /** Caption from the post-detail view. May be longer than the row preview. */
  caption: z.string(),
  media_url: z.string().optional(),
  thumbnail_url: z.string().optional(),
  media_type: z.enum(["reel", "photo", "carousel", "video", "unknown"]).optional(),
  likes_count: z.number().optional(),
  comments_count: z.number().optional(),
  posted_at_text: z.string().optional(),
  posted_at_utime: z.number().optional(),
  owner_handle: z.string().optional(),
  comments: z.array(InstagramCommentEntry),
  /** When true, the scraper expanded "View more comments" so this is the
   *  full thread. When false, only the comments visible above the fold. */
  exhaustive: z.boolean(),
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
  InboxListSnapshot,
  ThreadMessages,
  HomeSnapshot,
  RefreshRequest,
  InstagramPostsSnapshot,
  InstagramPostDetailSnapshot,
  OutboundCommentReply,
]);

export type WsMessage = z.infer<typeof WsMessageSchema>;
export type InboundDmMsg = z.infer<typeof InboundDM>;
export type InstagramPostsSnapshotMsg = z.infer<typeof InstagramPostsSnapshot>;
export type InstagramPostListEntryMsg = z.infer<typeof InstagramPostListEntry>;
export type InstagramPostDetailSnapshotMsg = z.infer<typeof InstagramPostDetailSnapshot>;
export type InstagramCommentEntryMsg = z.infer<typeof InstagramCommentEntry>;
export type OutboundCommentReplyMsg = z.infer<typeof OutboundCommentReply>;
export type OutboundReplyMsg = z.infer<typeof OutboundReply>;
export type SendResultMsg = z.infer<typeof SendResult>;
export type InboxSnapshotMsg = z.infer<typeof InboxSnapshot>;
export type InboxThreadEntry = z.infer<typeof InboxThreadEntry>;
export type InboxListSnapshotMsg = z.infer<typeof InboxListSnapshot>;
export type ThreadMessagesMsg = z.infer<typeof ThreadMessages>;
export type ThreadMessage = z.infer<typeof ThreadMessage>;
export type HomeSnapshotMsg = z.infer<typeof HomeSnapshot>;
export type RefreshRequestMsg = z.infer<typeof RefreshRequest>;
export type HomeRecentPost = z.infer<typeof HomeRecentPost>;
export type HomeTodoComment = z.infer<typeof HomeTodoComment>;

export function parseMessage(value: unknown): z.SafeParseReturnType<unknown, WsMessage> {
  return WsMessageSchema.safeParse(value);
}
