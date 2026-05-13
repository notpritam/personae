// apps/server/src/ws/extension-bridge.ts
// Single-connection extension bridge. Verifies HMAC envelopes, routes inbound DMs to a callback,
// drains queued outbounds on welcome, pushes new outbounds while connected.

import {
  signEnvelope,
  verifyEnvelope,
  type Envelope,
  type WsMessage,
  type InboundDmMsg,
  type InboxSnapshotMsg,
  type InboxListSnapshotMsg,
  type ThreadMessagesMsg,
  type HomeSnapshotMsg,
  type InstagramPostDetailSnapshotMsg,
  type InstagramPostsSnapshotMsg,
  type OutboundCommentReplyMsg,
  type OutboundReplyMsg,
  type RefreshRequestMsg,
} from "@personae/extension-bridge";
import type { OutboundQueue } from "./outbound-queue.js";

interface SocketLike {
  send(s: string): void;
  close(code: number, reason: string): void;
  readyState: number;
}

export interface ExtensionBridgeOpts {
  secret: string;
  pairedAvatar: string;
  queue: OutboundQueue;
  onInbound: (m: InboundDmMsg) => void;
  onInboxSnapshot?: (m: InboxSnapshotMsg) => void;
  onHomeSnapshot?: (m: HomeSnapshotMsg) => void;
  onInboxList?: (m: InboxListSnapshotMsg) => void;
  onThreadMessages?: (m: ThreadMessagesMsg) => void;
  onInstagramPosts?: (m: InstagramPostsSnapshotMsg) => void;
  onInstagramPostDetail?: (m: InstagramPostDetailSnapshotMsg) => void;
}

const SERVER_VERSION = "0.0.0";

export class ExtensionBridge {
  private socket: SocketLike | null = null;
  private seq = 0;
  private helloed = false;

  constructor(private readonly opts: ExtensionBridgeOpts) {}

  onOpen(sock: SocketLike): void {
    if (this.socket) this.socket.close(4002, "replaced by new connection");
    this.socket = sock;
    this.helloed = false;
  }

  onClose(): void {
    this.socket = null;
    this.helloed = false;
  }

  onMessage(sock: SocketLike, raw: string): void {
    let env: Envelope;
    try {
      env = JSON.parse(raw) as Envelope;
    } catch {
      sock.close(4001, "bad json");
      return;
    }
    const verified = verifyEnvelope(env, this.opts.secret);
    if (!verified) {
      sock.close(4001, "bad signature");
      return;
    }
    const msg = verified.payload;
    if (!this.helloed && msg.type !== "hello") {
      sock.close(4001, "hello required");
      return;
    }
    switch (msg.type) {
      case "hello":
        this.helloed = true;
        this.sendTyped({
          type: "welcome",
          server_version: SERVER_VERSION,
          paired_avatar: this.opts.pairedAvatar,
        });
        for (const queued of this.opts.queue.drain(this.opts.pairedAvatar)) this.sendTyped(queued);
        return;
      case "ping":
        this.sendTyped({ type: "pong" });
        return;
      case "pong":
        return;
      case "inbound_dm":
        this.opts.onInbound(msg);
        return;
      case "inbox_snapshot":
        this.opts.onInboxSnapshot?.(msg);
        return;
      case "home_snapshot":
        this.opts.onHomeSnapshot?.(msg);
        return;
      case "inbox_list_snapshot":
        this.opts.onInboxList?.(msg);
        return;
      case "thread_messages":
        this.opts.onThreadMessages?.(msg);
        return;
      case "instagram_posts_snapshot":
        this.opts.onInstagramPosts?.(msg);
        return;
      case "instagram_post_detail_snapshot":
        this.opts.onInstagramPostDetail?.(msg);
        return;
      case "send_result":
        return;
      case "welcome":
      case "outbound_reply":
      case "outbound_comment_reply":
      case "refresh_request":
        // Server→client only — ignore if a client ever echoes one.
        return;
      default: {
        const _exhaustive: never = msg;
        return _exhaustive;
      }
    }
  }

  pushOutbound(msg: OutboundReplyMsg): void {
    if (this.socket && this.helloed) {
      this.sendTyped(msg);
    } else {
      this.opts.queue.enqueue(this.opts.pairedAvatar, msg);
    }
  }

  pushRefresh(msg: RefreshRequestMsg): void {
    if (this.socket && this.helloed) {
      this.sendTyped(msg);
    } else {
      this.opts.queue.enqueue(this.opts.pairedAvatar, msg);
    }
  }

  pushCommentReply(msg: OutboundCommentReplyMsg): void {
    if (this.socket && this.helloed) {
      this.sendTyped(msg);
    } else {
      this.opts.queue.enqueue(this.opts.pairedAvatar, msg);
    }
  }

  isConnected(): boolean {
    return this.socket !== null && this.helloed;
  }

  private sendTyped(payload: WsMessage): void {
    if (!this.socket || this.socket.readyState !== 1) return;
    const env = signEnvelope({ seq: ++this.seq, payload }, this.opts.secret);
    this.socket.send(JSON.stringify(env));
  }
}
