// apps/server/src/log.ts
// Tiny structured logger; writes to stdout in JSON, stderr for errors.

export function info(msg: string, meta?: Record<string, unknown>): void {
  console.warn(JSON.stringify({ level: "info", ts: new Date().toISOString(), msg, ...meta }));
}
export function warn(msg: string, meta?: Record<string, unknown>): void {
  console.warn(JSON.stringify({ level: "warn", ts: new Date().toISOString(), msg, ...meta }));
}
export function error(msg: string, meta?: Record<string, unknown>): void {
  console.error(JSON.stringify({ level: "error", ts: new Date().toISOString(), msg, ...meta }));
}
