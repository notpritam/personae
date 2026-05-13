// apps/web/src/lib/api.ts
// Tiny fetch wrapper. /api is proxied to localhost:7878 by vite dev server.

import type {
  AssetMeta,
  AvatarState,
  Event,
  MemoryCategory,
  MemoryEntry,
  PostDraft,
  PostStatus,
} from "@personae/types";

const BASE = "/api";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

export type Platform = "instagram" | "facebook" | "whatsapp" | "x" | "tiktok" | "youtube" | "linkedin";

export interface Connector {
  platform: Platform;
  connected: boolean;
  via?: "meta_business_suite_extension" | "oauth" | "api_key";
  last_seen_at?: string | null;
}

export interface PersonaeConfig {
  schema_version: number;
  api_keys: { elevenlabs: string | null; replicate: string | null };
  preferences: { hil_default: "on" | "off"; backend_port: number };
  claude_code: { verified_at: string | null };
}

export interface AvatarSummary {
  name: string;
  tagline: string;
  created_at: string;
  updated_at: string;
}

export interface AvatarBundle {
  identity: {
    name: string;
    tagline: string;
    timezone: string;
    locale: string;
    created_at: string;
    updated_at: string;
  };
  persona: string;
  voice: string;
  flux: string;
}

export interface ScrapedThreadEntry {
  thread_key: string;
  sender_name: string;
  snippet: string;
  last_activity_ts: string;
  avatar_url?: string;
  unread?: boolean;
}

export interface InboxSnapshot {
  schema_version: 1;
  platform: Platform;
  updated_at: string;
  threads: ScrapedThreadEntry[];
}

export interface InboxList {
  schema_version: 1;
  platform: string;
  updated_at: string;
  threads: ScrapedThreadEntry[];
}

export interface ScrapedThreadMessage {
  message_id: string;
  dir: "in" | "out";
  text: string;
  ts_label?: string;
  image_url?: string;
}

export interface ScrapedThreadDoc {
  meta: {
    participant_name: string;
    participant_avatar_url?: string;
    last_updated: string;
  };
  messages: ScrapedThreadMessage[];
}

export interface HomeProfile {
  handle: string;
  profile_image_url?: string;
  platform: string;
}

export interface HomeInsights {
  followers: number;
}

export interface HomeTodoComment {
  selected_item_id: string;
  thread_url: string;
  commenter_handle: string;
  comment_text: string;
  and_others_text?: string;
  timestamp_relative: string;
  post_thumbnail_url?: string;
}

export interface HomeTodos {
  unread_comments_total: number;
  comments: HomeTodoComment[];
}

export interface HomeRecentPost {
  content_id: string;
  caption?: string;
  posted_at_text?: string;
  posted_at?: string | null;
  thumbnail_url?: string;
  post_type: "post" | "reel" | "carousel";
  insights_url?: string;
}

export interface HomeSnapshot {
  schema_version: 1;
  platform: string;
  scraped_at: string;
  updated_at: string;
  profile: HomeProfile;
  insights: HomeInsights;
  todos: HomeTodos;
  recent_posts: HomeRecentPost[];
}

export interface ThreadMessage {
  ts: string;
  dir: "in" | "out";
  text: string;
  via: Platform;
  draft_id?: string;
  message_id?: string;
}

export interface FanProfile {
  schema_version: 1;
  person_id: string;
  display_name: string;
  avatar_url?: string;
  first_seen_ts: string;
  last_seen_ts: string;
  msg_count: number;
  last_preview?: string;
}

export interface FanIdentity {
  platform: string;
  handle: string;
}

export interface FanListEntry {
  person_id: string;
  profile: FanProfile;
  identities: FanIdentity[];
}

export interface PlaygroundTurn {
  role: "user" | "assistant";
  text: string;
}

export type LensName = "direct" | "curious" | "warm" | "playful" | "extra_concise";

export interface ReplyCandidate {
  lens: LensName;
  /** Joined preview of all messages for display. */
  text: string;
  /** When set with length ≥ 2, this candidate is a multi-message burst —
   *  each entry will be sent as its own message with a small human-feel
   *  delay between them. */
  messages?: string[];
  prompt: string;
  error?: string;
}

export type TonePreset =
  | "default"
  | "casual"
  | "warm"
  | "flirty"
  | "playful"
  | "professional"
  | "cold"
  | "sarcastic"
  | "custom";

export type LengthPref = "terse" | "normal" | "generous";
export type ReplyLatency = "instant" | "minutes" | "hour" | "longer";
export type EnergyMatch = "match" | "one_above" | "one_below";
export type ConversationGoal =
  | "build_rapport"
  | "keep_at_arms_length"
  | "funnel_to_offer"
  | "keep_conversation_going"
  | "wind_down";

export interface FanControls {
  schema_version: 1;
  tone: TonePreset;
  custom_tone: string;
  length_pref: LengthPref;
  emoji_budget: number;
  address_by_name: boolean;
  custom_instructions: string;
  topic_blocklist: string[];
  reply_latency: ReplyLatency;
  send_first_allowed: boolean;
  mirror_language: boolean;
  conversation_goal: ConversationGoal;
  energy_match: EnergyMatch;
  updated_at: string;
}

export type RuleScope = "avatar_voice" | "avatar_persona" | "fan_learned";

export interface PendingRule {
  id: string;
  scope: RuleScope;
  confidence: "high" | "medium" | "low";
  created_at: string;
  source_pick_ts: string;
  person_id: string | null;
  status: "pending" | "approved" | "rejected";
  reasoning: string;
  rule_text: string;
}

export interface ScrapedCommentRow {
  comment_id: string;
  post_id: string;
  commenter_handle: string;
  commenter_display: string;
  commenter_avatar_url?: string;
  person_id?: string | null;
  text: string;
  utime: number;
  ts_relative: string;
  likes_count: number;
  first_seen_at: string;
  last_seen_at: string;
  status: "pending" | "replied" | "dismissed" | "skipped" | "stale";
}

export interface FlatCommentRow {
  comment_id: string;
  post_id: string;
  meta_post_id: string | null;
  commenter_handle: string;
  person_id: string | null;
  utime: number;
  text_preview: string | null;
  likes_count: number;
  status: "pending" | "replied" | "dismissed" | "skipped" | "stale";
  first_seen_at: string;
  last_seen_at: string;
  post_caption: string | null;
  post_thumbnail_url: string | null;
  post_media_url: string | null;
  post_media_type: string | null;
}

export interface ScrapedPostMeta {
  schema_version: 1;
  post_id: string;
  platform: string;
  post_url: string | null;
  media_url: string | null;
  thumbnail_url: string | null;
  media_type: string;
  caption: string;
  likes_count: number;
  comments_count: number;
  posted_at_text: string;
  posted_at_iso: string | null;
  posted_at_utime: number | null;
  first_scraped_at: string;
  last_scraped_at: string;
}

export interface ScrapedPostRow {
  post_id: string;
  platform: string;
  post_url: string | null;
  media_url: string | null;
  thumbnail_url: string | null;
  media_type: string | null;
  caption: string;
  posted_at_iso: string | null;
  posted_at_utime: number | null;
  likes_count: number;
  comments_count: number;
  replied_count: number;
  dismissed_count: number;
  pending_count: number;
  has_operator_context: boolean;
  is_sponsored: boolean;
  sponsor_brand: string | null;
  archived: boolean;
  first_scraped_at: string;
  last_scraped_at: string;
}

export interface ApprovalRow {
  id: string;
  kind: "dm_reply" | "comment_reply";
  platform: string;
  person_id: string | null;
  sender_handle: string;
  participant: string;
  inbound_excerpt: string;
  thread_url?: string;
  /** Only set for kind=comment_reply. */
  post_id?: string;
  comment_id?: string;
  created_at: string;
  candidates: ReplyCandidate[];
  status: "pending" | "sent" | "dismissed";
  picked_index?: number;
  picked_at?: string;
  remark?: string;
  /** Legacy field still emitted by the server for backwards compat. */
  proposed_text?: string;
}

export interface LearningEvent {
  ts: string;
  kind: "playground_pick" | "approvals_pick";
  avatar: string;
  person_id: string | null;
  candidates: { lens: string; text: string }[];
  picked_index: number;
  remark: string;
  picked_prompt?: string;
  fan_message?: string;
}

export const api = {
  getHealth: (): Promise<{ ok: boolean; version: string }> => req("/health"),
  getConfig: (): Promise<PersonaeConfig> => req("/config"),
  putConfig: (patch: Partial<PersonaeConfig>): Promise<PersonaeConfig> =>
    req("/config", { method: "PUT", body: JSON.stringify(patch) }),
  listAvatars: (): Promise<AvatarSummary[]> => req("/avatars"),
  createAvatar: (input: unknown): Promise<AvatarBundle> =>
    req("/avatars", { method: "POST", body: JSON.stringify(input) }),
  getAvatar: (name: string): Promise<AvatarBundle> => req(`/avatars/${encodeURIComponent(name)}`),
  patchAvatar: (name: string, patch: unknown): Promise<AvatarBundle> =>
    req(`/avatars/${encodeURIComponent(name)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  generateBackstory: (input: {
    name: string;
    tagline: string;
    hint?: string;
  }): Promise<{ backstory: string; family: string; what_they_do_online: string }> =>
    req("/generate/backstory", { method: "POST", body: JSON.stringify(input) }),
  generateBackstoryChat: (input: {
    name: string;
    tagline: string;
    messages: Array<{ role: "user" | "assistant"; content: string }>;
  }): Promise<{
    message: string;
    draft: { backstory: string; family: string; what_they_do_online: string };
  }> => req("/generate/backstory-chat", { method: "POST", body: JSON.stringify(input) }),

  // Events
  listEvents: (name: string): Promise<Event[]> => req(`/avatars/${encodeURIComponent(name)}/events`),
  addEvent: (
    name: string,
    input: {
      date: string;
      title: string;
      description?: string;
      location?: string;
      asset_id?: string;
      mood_at_time?: string;
      include_in_persona_md?: boolean;
    },
  ): Promise<Event> =>
    req(`/avatars/${encodeURIComponent(name)}/events`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateEvent: (
    name: string,
    id: string,
    patch: Partial<{
      date: string;
      title: string;
      description: string;
      location: string;
      asset_id: string;
      mood_at_time: string;
      include_in_persona_md: boolean;
    }>,
  ): Promise<Event> =>
    req(`/avatars/${encodeURIComponent(name)}/events/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteEvent: async (name: string, id: string): Promise<void> => {
    const res = await fetch(`/api/avatars/${encodeURIComponent(name)}/events/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  },

  // Memory
  listMemory: (name: string): Promise<MemoryEntry[]> => req(`/avatars/${encodeURIComponent(name)}/memory`),
  addMemoryEntry: (
    name: string,
    input: {
      category: MemoryCategory;
      key: string;
      value: string;
      context?: string;
      include_in_persona_md?: boolean;
    },
  ): Promise<MemoryEntry> =>
    req(`/avatars/${encodeURIComponent(name)}/memory`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateMemoryEntry: (
    name: string,
    id: string,
    patch: Partial<{
      category: MemoryCategory;
      key: string;
      value: string;
      context: string;
      include_in_persona_md: boolean;
    }>,
  ): Promise<MemoryEntry> =>
    req(`/avatars/${encodeURIComponent(name)}/memory/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteMemoryEntry: async (name: string, id: string): Promise<void> => {
    const res = await fetch(`/api/avatars/${encodeURIComponent(name)}/memory/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  },

  // State
  getState: (name: string): Promise<AvatarState> => req(`/avatars/${encodeURIComponent(name)}/state`),
  updateState: (
    name: string,
    patch: {
      mood?: string | null;
      activity?: string | null;
      location?: string | null;
    },
  ): Promise<AvatarState> =>
    req(`/avatars/${encodeURIComponent(name)}/state`, {
      method: "PUT",
      body: JSON.stringify(patch),
    }),

  // Assets — note: addAsset is multipart, doesn't use req() wrapper
  listAssets: (name: string): Promise<AssetMeta[]> => req(`/avatars/${encodeURIComponent(name)}/assets`),
  addAsset: async (
    name: string,
    input: { file: File; category: string; description?: string },
  ): Promise<AssetMeta> => {
    const form = new FormData();
    form.append("file", input.file);
    form.append("category", input.category);
    if (input.description !== undefined) form.append("description", input.description);
    const res = await fetch(`/api/avatars/${encodeURIComponent(name)}/assets`, {
      method: "POST",
      body: form,
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return (await res.json()) as AssetMeta;
  },
  deleteAsset: async (name: string, id: string): Promise<void> => {
    const res = await fetch(`/api/avatars/${encodeURIComponent(name)}/assets/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  },
  assetBytesUrl: (name: string, id: string): string =>
    `/api/avatars/${encodeURIComponent(name)}/assets/${encodeURIComponent(id)}/bytes`,

  // Connectors
  getConnectors: (name: string): Promise<Connector[]> =>
    req(`/avatars/${encodeURIComponent(name)}/connectors`),

  // Inbox (scrape-driven, extension-fed)
  listInboxSnapshots: (name: string): Promise<InboxSnapshot[]> =>
    req(`/avatars/${encodeURIComponent(name)}/inbox`),
  listInboxLists: (name: string): Promise<InboxList[]> => req(`/avatars/${encodeURIComponent(name)}/inbox`),
  listHomeSnapshots: (name: string): Promise<HomeSnapshot[]> =>
    req(`/avatars/${encodeURIComponent(name)}/home`),
  listThreadMessages: (name: string, platform: Platform, handle: string): Promise<ThreadMessage[]> =>
    req(`/avatars/${encodeURIComponent(name)}/inbox/${platform}/${encodeURIComponent(handle)}/messages`),
  getThreadMessages: (name: string, platform: string, thread_key: string): Promise<ScrapedThreadDoc | null> =>
    req<ScrapedThreadDoc>(
      `/avatars/${encodeURIComponent(name)}/inbox/${platform}/${encodeURIComponent(thread_key)}/messages`,
    ).catch(() => null),
  refreshInbox: async (name: string, platform: string): Promise<void> => {
    const res = await fetch(`${BASE}/avatars/${encodeURIComponent(name)}/inbox/${platform}/refresh`, {
      method: "POST",
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  },
  refreshThread: async (name: string, platform: string, thread_key: string): Promise<void> => {
    const res = await fetch(
      `${BASE}/avatars/${encodeURIComponent(name)}/inbox/${platform}/${encodeURIComponent(thread_key)}/refresh`,
      { method: "POST" },
    );
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  },
  deepRescrapeThread: async (name: string, platform: string, thread_key: string): Promise<void> => {
    const res = await fetch(
      `${BASE}/avatars/${encodeURIComponent(name)}/inbox/${platform}/${encodeURIComponent(thread_key)}/deep-rescrape`,
      { method: "POST" },
    );
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  },

  // Fans (per-person aggregate over identities + profile)
  listFans: (name: string): Promise<FanListEntry[]> => req(`/avatars/${encodeURIComponent(name)}/fans`),
  getFan: (name: string, personId: string): Promise<FanListEntry | null> =>
    req<FanListEntry>(`/avatars/${encodeURIComponent(name)}/fans/${encodeURIComponent(personId)}`).catch(
      () => null,
    ),
  getFanNotes: (name: string, personId: string): Promise<{ body: string }> =>
    req(`/avatars/${encodeURIComponent(name)}/fans/${encodeURIComponent(personId)}/notes`),
  putFanNotes: (name: string, personId: string, body: string): Promise<void> =>
    req<{ ok: true }>(`/avatars/${encodeURIComponent(name)}/fans/${encodeURIComponent(personId)}/notes`, {
      method: "PUT",
      body: JSON.stringify({ body }),
    }).then(() => undefined),
  getFanFacts: (name: string, personId: string): Promise<{ body: string }> =>
    req(`/avatars/${encodeURIComponent(name)}/fans/${encodeURIComponent(personId)}/facts`),
  getFanLikes: (name: string, personId: string): Promise<{ body: string }> =>
    req(`/avatars/${encodeURIComponent(name)}/fans/${encodeURIComponent(personId)}/likes`),
  getFanDislikes: (name: string, personId: string): Promise<{ body: string }> =>
    req(`/avatars/${encodeURIComponent(name)}/fans/${encodeURIComponent(personId)}/dislikes`),
  getFanBoundaries: (name: string, personId: string): Promise<{ body: string }> =>
    req(`/avatars/${encodeURIComponent(name)}/fans/${encodeURIComponent(personId)}/boundaries`),
  getFanTimeline: (name: string, personId: string): Promise<{ body: string }> =>
    req(`/avatars/${encodeURIComponent(name)}/fans/${encodeURIComponent(personId)}/timeline`),
  extractFacts: (name: string, personId: string): Promise<{ appended: number }> =>
    req(`/avatars/${encodeURIComponent(name)}/fans/${encodeURIComponent(personId)}/extract-facts`, {
      method: "POST",
    }),
  refreshContext: (name: string, personId: string): Promise<{ length: number }> =>
    req(`/avatars/${encodeURIComponent(name)}/fans/${encodeURIComponent(personId)}/refresh-context`, {
      method: "POST",
    }),
  getFanContext: (name: string, personId: string): Promise<{ body: string }> =>
    req(`/avatars/${encodeURIComponent(name)}/fans/${encodeURIComponent(personId)}/context`),

  // Playground — operator-driven simulated reply. Stateless, does NOT mutate
  // chat.jsonl, facts.md, or anything else. Returns the prompt too for
  // transparency.
  playgroundReply: (
    name: string,
    personId: string,
    messages: PlaygroundTurn[],
  ): Promise<{ reply: string; prompt: string }> =>
    req(`/avatars/${encodeURIComponent(name)}/playground/reply`, {
      method: "POST",
      body: JSON.stringify({ person_id: personId, messages }),
    }),

  playgroundCandidates: (
    name: string,
    personId: string,
    messages: PlaygroundTurn[],
  ): Promise<{ candidates: ReplyCandidate[] }> =>
    req(`/avatars/${encodeURIComponent(name)}/playground/candidates`, {
      method: "POST",
      body: JSON.stringify({ person_id: personId, messages }),
    }),

  playgroundPick: (
    name: string,
    payload: {
      person_id: string | null;
      candidates: ReplyCandidate[];
      picked_index: number;
      remark: string;
      fan_message?: string;
    },
  ): Promise<{ ok: true; logged_at: string }> =>
    req(`/avatars/${encodeURIComponent(name)}/playground/pick`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Per-fan operator controls
  getFanControls: (name: string, personId: string): Promise<FanControls> =>
    req(`/avatars/${encodeURIComponent(name)}/fans/${encodeURIComponent(personId)}/controls`),
  putFanControls: (name: string, personId: string, patch: Partial<FanControls>): Promise<FanControls> =>
    req(`/avatars/${encodeURIComponent(name)}/fans/${encodeURIComponent(personId)}/controls`, {
      method: "PUT",
      body: JSON.stringify(patch),
    }),
  resetFanControls: (name: string, personId: string): Promise<FanControls> =>
    req(`/avatars/${encodeURIComponent(name)}/fans/${encodeURIComponent(personId)}/controls/reset`, {
      method: "POST",
    }),

  // Per-fan learned rules (auto-applied from approved pending_rules with scope=fan_learned)
  getFanLearned: (name: string, personId: string): Promise<{ body: string }> =>
    req(`/avatars/${encodeURIComponent(name)}/fans/${encodeURIComponent(personId)}/learned`),
  putFanLearned: (name: string, personId: string, body: string): Promise<{ ok: true }> =>
    req(`/avatars/${encodeURIComponent(name)}/fans/${encodeURIComponent(personId)}/learned`, {
      method: "PUT",
      body: JSON.stringify({ body }),
    }),

  // Rule review queue
  listPendingRules: (name: string): Promise<PendingRule[]> =>
    req(`/avatars/${encodeURIComponent(name)}/rules`),
  listRecentPicks: (name: string): Promise<LearningEvent[]> =>
    req(`/avatars/${encodeURIComponent(name)}/rules/recent-picks`),
  approveRule: (name: string, ruleId: string, ruleText?: string): Promise<{ ok: true; rule: PendingRule }> =>
    req(`/avatars/${encodeURIComponent(name)}/rules/${encodeURIComponent(ruleId)}/approve`, {
      method: "POST",
      body: JSON.stringify(ruleText !== undefined ? { rule_text: ruleText } : {}),
    }),
  rejectRule: (name: string, ruleId: string): Promise<{ ok: true; rule: PendingRule }> =>
    req(`/avatars/${encodeURIComponent(name)}/rules/${encodeURIComponent(ruleId)}/reject`, {
      method: "POST",
    }),
  editRule: (name: string, ruleId: string, ruleText: string): Promise<{ ok: true; rule: PendingRule }> =>
    req(`/avatars/${encodeURIComponent(name)}/rules/${encodeURIComponent(ruleId)}`, {
      method: "PUT",
      body: JSON.stringify({ rule_text: ruleText }),
    }),

  // Approvals queue (real DMs awaiting operator pick)
  listApprovals: (name: string, all = false): Promise<ApprovalRow[]> =>
    req(`/avatars/${encodeURIComponent(name)}/approvals${all ? "?all=1" : ""}`),
  pickApproval: (
    name: string,
    id: string,
    picked_index: number,
    remark: string,
    opts: { mark_done?: boolean } = {},
  ): Promise<{ ok: true; row: ApprovalRow }> =>
    req(`/avatars/${encodeURIComponent(name)}/approvals/${encodeURIComponent(id)}/pick`, {
      method: "POST",
      body: JSON.stringify({
        picked_index,
        remark,
        ...(opts.mark_done === true ? { mark_done: true } : {}),
      }),
    }),
  dismissApproval: (name: string, id: string): Promise<{ ok: true; row: ApprovalRow }> =>
    req(`/avatars/${encodeURIComponent(name)}/approvals/${encodeURIComponent(id)}/dismiss`, {
      method: "POST",
    }),
  backfillApprovals: (name: string): Promise<{ scanned: number; eligible: number }> =>
    req(`/avatars/${encodeURIComponent(name)}/approvals/backfill`, { method: "POST" }),
  generateApproval: (
    name: string,
    platform: string,
    handle: string,
  ): Promise<{ ok: true; row: ApprovalRow }> =>
    req(`/avatars/${encodeURIComponent(name)}/approvals/generate`, {
      method: "POST",
      body: JSON.stringify({ platform, handle }),
    }),

  // Direct DM send — bypass the candidate flow, operator types and sends.
  // Hits the existing dm-send route (chat.jsonl write + extension outbound).
  sendDm: (
    name: string,
    platform: string,
    handle: string,
    text: string,
  ): Promise<{ ok: true; marker: string }> =>
    req(`/avatars/${encodeURIComponent(name)}/dm/${encodeURIComponent(platform)}/send`, {
      method: "POST",
      body: JSON.stringify({ handle, text }),
    }),

  // Scraped IG posts (comments pipeline, P1)
  listScrapedPosts: (name: string): Promise<ScrapedPostRow[]> =>
    req(`/avatars/${encodeURIComponent(name)}/scraped-posts`),
  getScrapedPost: (name: string, postId: string): Promise<{ meta: ScrapedPostMeta; context: string }> =>
    req(`/avatars/${encodeURIComponent(name)}/scraped-posts/${encodeURIComponent(postId)}`),
  putScrapedPostContext: (name: string, postId: string, body: string): Promise<{ ok: true }> =>
    req(`/avatars/${encodeURIComponent(name)}/scraped-posts/${encodeURIComponent(postId)}/context`, {
      method: "PUT",
      body: JSON.stringify({ body }),
    }),
  getScrapedPostStats: (
    name: string,
    postId: string,
  ): Promise<Array<{ scraped_at: string; likes_count: number | null; comments_count: number | null }>> =>
    req(`/avatars/${encodeURIComponent(name)}/scraped-posts/${encodeURIComponent(postId)}/stats`),
  getScrapedPostComments: (name: string, postId: string): Promise<ScrapedCommentRow[]> =>
    req(`/avatars/${encodeURIComponent(name)}/scraped-posts/${encodeURIComponent(postId)}/comments`),
  refreshScrapedPost: (name: string, postId: string): Promise<{ ok: true }> =>
    req(`/avatars/${encodeURIComponent(name)}/scraped-posts/${encodeURIComponent(postId)}/refresh`, {
      method: "POST",
    }),
  deepRefreshScrapedPost: (name: string, postId: string): Promise<{ ok: true }> =>
    req(`/avatars/${encodeURIComponent(name)}/scraped-posts/${encodeURIComponent(postId)}/deep-refresh`, {
      method: "POST",
    }),
  refreshAllScrapedPosts: (name: string): Promise<{ ok: true }> =>
    req(`/avatars/${encodeURIComponent(name)}/scraped-posts/refresh-all`, { method: "POST" }),
  archiveScrapedPost: (name: string, postId: string): Promise<{ ok: true }> =>
    req(`/avatars/${encodeURIComponent(name)}/scraped-posts/${encodeURIComponent(postId)}/archive`, {
      method: "POST",
    }),
  unarchiveScrapedPost: (name: string, postId: string): Promise<{ ok: true }> =>
    req(`/avatars/${encodeURIComponent(name)}/scraped-posts/${encodeURIComponent(postId)}/unarchive`, {
      method: "POST",
    }),
  // Per-comment approval row generation. Stages 5 candidates + returns
  // the new ApprovalRow (or the existing pending one if 409).
  generateCommentReply: (
    name: string,
    postId: string,
    commentId: string,
    opts: { force?: boolean } = {},
  ): Promise<{ ok: true; row: ApprovalRow; reused?: boolean }> =>
    req(
      `/avatars/${encodeURIComponent(name)}/scraped-posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}/generate-reply${opts.force === true ? "?force=1" : ""}`,
      { method: "POST" },
    ),
  // All approvals tied to a single post (kind=comment_reply only). Used by
  // the post detail page to hang the candidate strips under each comment.
  listPostApprovals: (name: string, postId: string): Promise<ApprovalRow[]> =>
    req(`/avatars/${encodeURIComponent(name)}/scraped-posts/${encodeURIComponent(postId)}/approvals`),

  // Flat list of every scraped comment across every post — for the
  // /comments dashboard overview.
  listAllComments: (
    name: string,
    opts: { limit?: number; status?: "pending" | "replied" | "dismissed" | "skipped" } = {},
  ): Promise<FlatCommentRow[]> => {
    const q = new URLSearchParams();
    if (opts.limit !== undefined) q.set("limit", String(opts.limit));
    if (opts.status !== undefined) q.set("status", opts.status);
    const qs = q.toString();
    return req(`/avatars/${encodeURIComponent(name)}/comments${qs.length > 0 ? "?" + qs : ""}`);
  },

  // Posts (operator-authored drafts — separate concept from scraped posts)
  listPosts: (name: string): Promise<PostDraft[]> => req(`/avatars/${encodeURIComponent(name)}/posts`),
  listAllPosts: (status?: PostStatus): Promise<PostDraft[]> =>
    req(status === undefined ? "/posts" : `/posts?status=${encodeURIComponent(status)}`),
  addPost: (
    name: string,
    input: {
      asset_id?: string | null;
      caption?: string;
      status?: PostStatus;
    },
  ): Promise<PostDraft> =>
    req(`/avatars/${encodeURIComponent(name)}/posts`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updatePost: (
    name: string,
    id: number,
    patch: Partial<{
      asset_id: string | null;
      caption: string;
      status: PostStatus;
    }>,
  ): Promise<PostDraft> =>
    req(`/avatars/${encodeURIComponent(name)}/posts/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deletePost: async (name: string, id: number): Promise<void> => {
    const res = await fetch(`/api/avatars/${encodeURIComponent(name)}/posts/${id}`, {
      method: "DELETE",
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  },
};
