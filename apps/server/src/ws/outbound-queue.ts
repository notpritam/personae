// apps/server/src/ws/outbound-queue.ts
// Per-avatar FIFO of pending outbound_reply messages awaiting a connected extension.

import type { OutboundReplyMsg } from "@personae/extension-bridge";

export class OutboundQueue {
  private readonly q: Map<string, OutboundReplyMsg[]> = new Map();

  enqueue(avatar: string, msg: OutboundReplyMsg): void {
    const list = this.q.get(avatar) ?? [];
    list.push(msg);
    this.q.set(avatar, list);
  }

  drain(avatar: string): OutboundReplyMsg[] {
    const list = this.q.get(avatar) ?? [];
    this.q.set(avatar, []);
    return list;
  }

  size(avatar: string): number {
    return (this.q.get(avatar) ?? []).length;
  }
}
