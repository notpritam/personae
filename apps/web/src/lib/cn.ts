// apps/web/src/lib/cn.ts
// Conditional className helper. Phase 1 ships a tiny join; class-variance-authority shows up
// when components need variant management in later tasks.

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
