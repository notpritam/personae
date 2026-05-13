// apps/server/src/ws/outbound-queue.ts
// Per-avatar FIFO of pending server→client messages awaiting a connected
// extension. Covers DM outbounds, refresh requests, and comment replies.

import type {
  OutboundCommentReplyMsg,
  OutboundReplyMsg,
  RefreshRequestMsg,
} from "@personae/extension-bridge";

export type QueuedMsg = OutboundReplyMsg | RefreshRequestMsg | OutboundCommentReplyMsg;

export class OutboundQueue {
  private readonly q: Map<string, QueuedMsg[]> = new Map();

  enqueue(avatar: string, msg: QueuedMsg): void {
    const list = this.q.get(avatar) ?? [];
    list.push(msg);
    this.q.set(avatar, list);
  }

  drain(avatar: string): QueuedMsg[] {
    const list = this.q.get(avatar) ?? [];
    this.q.set(avatar, []);
    return list;
  }

  size(avatar: string): number {
    return (this.q.get(avatar) ?? []).length;
  }
}
