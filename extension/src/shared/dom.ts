// extension/src/shared/dom.ts
// Tiny DOM helpers shared across content scripts.

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function text(el: Element | null | undefined): string {
  return el?.textContent?.trim() ?? "";
}
