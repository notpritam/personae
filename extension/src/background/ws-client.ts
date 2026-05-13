// extension/src/background/ws-client.ts
// Service-worker WebSocket client with exponential-backoff reconnect.

import { signEnvelopeBrowser, verifyEnvelopeBrowser } from "../shared/hmac.js";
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
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    void signEnvelopeBrowser({ seq: ++this.seq, payload }, this.secret).then((env) => {
      this.ws?.send(JSON.stringify(env));
    });
  }

  private setState(s: ConnState): void {
    this.state = s;
    for (const l of this.stateListeners) l(s);
  }

  private connect(): void {
    this.setState("connecting");
    const ws = new WebSocket(URL);
    this.ws = ws;
    ws.onopen = () => {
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
            this.setState("auth_failed");
            ws.close();
            return;
          }
          for (const l of this.listeners) l(verified.payload);
        } catch {
          // ignore malformed frames
        }
      })();
    };
    ws.onclose = () => {
      this.ws = null;
      if (this.state === "auth_failed") return;
      this.setState("disconnected");
      setTimeout(() => this.connect(), this.backoff);
      this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS);
    };
    ws.onerror = () => {
      /* close handler reconnects */
    };
  }
}
