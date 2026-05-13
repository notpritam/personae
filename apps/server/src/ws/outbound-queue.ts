// apps/server/src/ws/outbound-queue.ts
// Per-avatar FIFO of pending server→client messages (outbound_reply + refresh_request)
// awaiting a connected extension.

import type { OutboundReplyMsg, RefreshRequestMsg } from "@personae/extension-bridge";

export type QueuedMsg = OutboundReplyMsg | RefreshRequestMsg;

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
