// extension/src/background/ws-client.ts
// Service-worker WebSocket client with exponential-backoff reconnect.

import { signEnvelopeBrowser, verifyEnvelopeBrowser } from "../shared/hmac.js";
import { log } from "../shared/logger.js";
import type { WsMessage } from "@personae/extension-bridge";

const URL = "ws://127.0.0.1:7878/ws/extension";
const MAX_BACKOFF_MS = 30_000;

export type ConnState = "disconnected" | "connecting" | "connected" | "auth_failed";

export class WsClient {
  private ws: WebSocket | null = null;
  private backoff = 500;
  private seq = 0;
  private state: ConnState = "disconnected";
  private readonly listeners = new Set<(msg: WsMessage) => void>();
  private readonly stateListeners = new Set<(s: ConnState) => void>();

  constructor(private secret: string) {}

  start(): void {
    this.connect();
  }

  setSecret(secret: string): void {
    this.secret = secret;
    log.info("ws: secret rebound (length=" + secret.length + ")");
    // Repairing secret resets the auth_failed gate so reconnect resumes.
    if (this.state === "auth_failed") {
      this.setState("disconnected");
      this.backoff = 500;
    }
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
    log.info("ws: send", { type: payload.type });
    void signEnvelopeBrowser({ seq: ++this.seq, payload }, this.secret).then((env) => {
      this.ws?.send(JSON.stringify(env));
    });
  }

  private setState(s: ConnState): void {
    this.state = s;
    log.info("ws: state ->", { state: s });
    for (const l of this.stateListeners) l(s);
  }

  private connect(): void {
    log.info("ws: connect attempt", { url: URL });
    this.setState("connecting");
    const ws = new WebSocket(URL);
    this.ws = ws;
    ws.onopen = () => {
      log.info("ws: open");
      this.setState("connected");
      this.backoff = 500;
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
      setTimeout(() => this.connect(), this.backoff);
      this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS);
    };
    ws.onerror = (evt) => {
      log.warn("ws: error", { type: evt.type });
      /* close handler reconnects */
    };
  }
}
