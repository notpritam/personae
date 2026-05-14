// extension/src/shared/runtime-guard.ts
// Helpers that defend content-script timer loops against the
// "Extension context invalidated" state. After an extension reload, content
// scripts in still-open tabs are orphaned — chrome.runtime.id becomes
// undefined and every chrome.* call throws synchronously. Without guards
// we'd spam the console + burn CPU on every interval.

export function extensionContextAlive(): boolean {
  try {
    return typeof chrome !== "undefined" && chrome.runtime?.id !== undefined;
  } catch {
    return false;
  }
}

/**
 * Fire-and-forget chrome.runtime.sendMessage. Returns null instead of
 * throwing when the extension context is gone or the SW isn't listening.
 * Use this everywhere we don't actually consume the response — explicit
 * awaiting call sites should still handle errors themselves.
 */
export function safeSendMessage<T = unknown>(message: unknown): Promise<T | null> {
  if (!extensionContextAlive()) return Promise.resolve(null);
  try {
    return (chrome.runtime.sendMessage(message) as Promise<T>).catch(() => null);
  } catch {
    return Promise.resolve(null);
  }
}
