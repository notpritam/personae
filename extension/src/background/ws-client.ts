// extension/src/background/ws-client.ts
// Service-worker WebSocket client with exponential-backoff reconnect, a
// cancellable reconnect timer, and a serialized send queue so wire-order
// matches the seq we assigned to each payload.

import { signEnvelopeBrowser, verifyEnvelopeBrowser } from "../shared/hmac.js";
import { log } from "../shared/logger.js";
import type { WsMessage } from "@personae/extension-bridge";

const URL = "ws://127.0.0.1:7878/ws/extension";
const MAX_BACKOFF_MS = 30_000;
const INITIAL_BACKOFF_MS = 500;

export type ConnState = "disconnected" | "connecting" | "connected" | "auth_failed";

export class WsClient {
  private ws: WebSocket | null = null;
  private backoff = INITIAL_BACKOFF_MS;
  private seq = 0;
  private state: ConnState = "disconnected";
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  // Chains async sign-and-write calls so two sends fired back-to-back can't
  // land on the wire out of order. Reset on every connect so a tail rooted
  // on a closed socket doesn't block sends on the new one.
  private sendTail: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<(msg: WsMessage) => void>();
  private readonly stateListeners = new Set<(s: ConnState) => void>();

  constructor(private secret: string) {}

  start(): void {
    this.connect();
  }

  setSecret(secret: string): void {
    this.secret = secret;
    log.info("ws: secret rebound (length=" + secret.length + ")");
    // Repairing the secret resets the auth_failed gate so reconnect resumes.
    if (this.state === "auth_failed") {
      this.setState("disconnected");
      this.backoff = INITIAL_BACKOFF_MS;
    }
    // Any pending reconnect timer was scheduled with the previous secret;
    // cancel it so we don't race with the manual reconnect below.
    this.cancelReconnect();
    if (this.ws) {
      this.ws.close();
    } else {
      this.connect();
    }
  }

  onMessage(fn: (m: WsMessage) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onState(fn: (s: ConnState) => void): () => void {
    this.stateListeners.add(fn);
    fn(this.state);
    return () => this.stateListeners.delete(fn);
  }

  send(payload: WsMessage): void {
    if (this.ws?.readyState !== WebSocket.OPEN) {
      log.warn("ws: send skipped — socket not open", { type: payload.type, state: this.state });
      return;
    }
    const seq = ++this.seq;
    log.info("ws: send", { type: payload.type, seq });
    // Capture the socket the seq was assigned against. If reconnection
    // happens before this tail entry runs, ws will have advanced — skip
    // the send rather than write a stale-secret signature to a new socket.
    const targetWs = this.ws;
    this.sendTail = this.sendTail.then(async () => {
      if (this.ws !== targetWs || targetWs.readyState !== WebSocket.OPEN) {
        log.warn("ws: send dropped — socket changed between enqueue and write", { seq, type: payload.type });
        return;
      }
      try {
        const env = await signEnvelopeBrowser({ seq, payload }, this.secret);
        targetWs.send(JSON.stringify(env));
      } catch (err) {
        log.warn("ws: send/sign failed", { seq, err: String(err) });
      }
    });
  }

  private setState(s: ConnState): void {
    this.state = s;
    log.info("ws: state ->", { state: s });
    for (const l of this.stateListeners) l(s);
  }

  private cancelReconnect(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return; // already scheduled
    const delay = this.backoff;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
    this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS);
  }

  private connect(): void {
    this.cancelReconnect();
    log.info("ws: connect attempt", { url: URL });
    this.setState("connecting");
    const ws = new WebSocket(URL);
    this.ws = ws;
    // Each new socket starts a new seq sequence and a fresh send queue —
    // mirrors server-side per-connection sequence tracking.
    this.seq = 0;
    this.sendTail = Promise.resolve();
    ws.onopen = () => {
      log.info("ws: open");
      this.setState("connected");
      this.backoff = INITIAL_BACKOFF_MS;
      this.send({ type: "hello", client_id: "extension", version: "0.0.1" });
    };
    ws.onmessage = (evt) => {
      void (async () => {
        try {
          const env = JSON.parse(typeof evt.data === "string" ? evt.data : "") as {
            seq: number;
            sig: string;
            payload: WsMessage;
          };
          const verified = await verifyEnvelopeBrowser(env, this.secret);
          if (!verified) {
            log.warn("ws: auth_failed — close gate engaged");
            this.setState("auth_failed");
            ws.close();
            return;
          }
          log.info("ws: recv", { type: verified.payload.type });
          for (const l of this.listeners) l(verified.payload);
        } catch {
          // ignore malformed frames
        }
      })();
    };
    ws.onclose = (evt) => {
      this.ws = null;
      if (this.state === "auth_failed") {
        log.info("ws: close (auth_failed — not reconnecting)", { code: evt.code });
        return;
      }
      log.info("ws: close", { code: evt.code, reason: evt.reason, backoffMs: this.backoff });
      this.setState("disconnected");
      this.scheduleReconnect();
    };
    ws.onerror = (evt) => {
      log.warn("ws: error", { type: evt.type });
      /* close handler reconnects */
    };
  }
}
