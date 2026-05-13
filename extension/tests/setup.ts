// extension/tests/setup.ts
// Vitest global setup — polyfills that jsdom 25 does not provide out-of-the-box.
// These are test-only shims; the production code targets real Chrome where these
// APIs are native.

// ── DataTransfer ──────────────────────────────────────────────────────────────
// Used in dom-injector.ts to build synthetic ClipboardEvents.
if (typeof globalThis.DataTransfer === "undefined") {
  class DataTransferPolyfill {
    private readonly _data: Map<string, string> = new Map();
    readonly files: FileList = { length: 0, item: () => null } as unknown as FileList;

    setData(format: string, data: string): void {
      this._data.set(format, data);
    }

    getData(format: string): string {
      return this._data.get(format) ?? "";
    }

    clearData(format?: string): void {
      if (format) this._data.delete(format);
      else this._data.clear();
    }

    get types(): readonly string[] {
      return Array.from(this._data.keys());
    }
  }

  // @ts-expect-error — polyfill for jsdom test environment
  globalThis.DataTransfer = DataTransferPolyfill;
}

// ── ClipboardEvent ────────────────────────────────────────────────────────────
// jsdom 25 does not implement ClipboardEvent. We extend Event to provide a
// minimal shim with `clipboardData` support.
if (typeof globalThis.ClipboardEvent === "undefined") {
  class ClipboardEventPolyfill extends Event {
    readonly clipboardData: DataTransfer | null;

    constructor(type: string, eventInitDict?: ClipboardEventInit & { clipboardData?: DataTransfer | null }) {
      super(type, eventInitDict);
      this.clipboardData = eventInitDict?.clipboardData ?? null;
    }
  }

  (globalThis as Record<string, unknown>)["ClipboardEvent"] = ClipboardEventPolyfill;
}
