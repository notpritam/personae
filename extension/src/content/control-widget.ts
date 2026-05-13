// extension/src/content/control-widget.ts
// Floating control widget for the crawler. Renders a small fixed-position card
// at the bottom-right of the Business Suite page with pause/resume + last-pass
// timestamp. Inline styles only to avoid clashes with Meta's CSS.

import type { CrawlerControl } from "./auto-crawler.js";
import { log } from "../shared/logger.js";

const WIDGET_ID = "personae-crawler-widget";
const DOT_ID = "personae-crawler-widget-dot";
const COLLAPSED_STORAGE_KEY = "personae.crawler_widget_collapsed";
const REMOUNT_CHECK_MS = 5000;
const Z_INDEX = "2147483000";

interface WidgetRefs {
  root: HTMLDivElement;
  statusDot: HTMLSpanElement;
  lastPassText: HTMLSpanElement;
  toggleButton: HTMLButtonElement;
}

export function mountControlWidget(control: CrawlerControl): void {
  let collapsed = false;
  let refs: WidgetRefs | null = null;
  let dotEl: HTMLDivElement | null = null;

  const render = (): void => {
    removeExisting();
    if (collapsed) {
      dotEl = buildCollapsedDot(() => {
        collapsed = false;
        void persistCollapsed(false);
        render();
      });
      document.body.appendChild(dotEl);
    } else {
      refs = buildExpandedCard({
        onToggleEnabled: () => {
          control.setEnabled(!control.isEnabled());
          applyEnabledState();
        },
        onCollapse: () => {
          collapsed = true;
          void persistCollapsed(true);
          render();
        },
      });
      document.body.appendChild(refs.root);
      applyEnabledState();
    }
  };

  const applyEnabledState = (): void => {
    if (!refs) return;
    const on = control.isEnabled();
    refs.statusDot.style.backgroundColor = on ? "#22c55e" : "#9ca3af";
    refs.toggleButton.textContent = on ? "Pause" : "Resume";
  };

  // Read collapsed flag from storage, then render.
  void (async (): Promise<void> => {
    try {
      const got = await chrome.storage.local.get(COLLAPSED_STORAGE_KEY);
      const stored = got[COLLAPSED_STORAGE_KEY];
      if (typeof stored === "boolean") collapsed = stored;
    } catch (e) {
      log.warn("widget: failed to read collapsed flag", e);
    }
    render();
  })();

  // Update last-pass timestamp when the crawler ticks.
  control.onPassStart(() => {
    if (refs && document.body.contains(refs.root)) {
      refs.lastPassText.textContent = `Last pass: ${new Date().toLocaleTimeString()}`;
    }
  });

  // Defensive remount: if the SPA blows away our node, re-append.
  setInterval(() => {
    if (collapsed) {
      if (dotEl && !document.body.contains(dotEl)) render();
    } else {
      if (refs && !document.body.contains(refs.root)) render();
    }
  }, REMOUNT_CHECK_MS);
}

function removeExisting(): void {
  const prev = document.getElementById(WIDGET_ID);
  if (prev) prev.remove();
  const prevDot = document.getElementById(DOT_ID);
  if (prevDot) prevDot.remove();
}

async function persistCollapsed(value: boolean): Promise<void> {
  try {
    await chrome.storage.local.set({ [COLLAPSED_STORAGE_KEY]: value });
  } catch (e) {
    log.warn("widget: failed to persist collapsed flag", e);
  }
}

function buildExpandedCard(handlers: { onToggleEnabled: () => void; onCollapse: () => void }): WidgetRefs {
  const root = document.createElement("div");
  root.id = WIDGET_ID;
  applyStyles(root, {
    position: "fixed",
    bottom: "16px",
    right: "16px",
    width: "220px",
    backgroundColor: "#ffffff",
    border: "1px solid #e5e7eb",
    borderRadius: "12px",
    boxShadow: "0 4px 12px rgba(0, 0, 0, 0.08)",
    padding: "10px 12px",
    zIndex: Z_INDEX,
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    fontSize: "12px",
    color: "#111827",
    pointerEvents: "auto",
    boxSizing: "border-box",
  });

  // Title row: leading bullet + label + trailing status dot.
  const titleRow = document.createElement("div");
  applyStyles(titleRow, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
  });

  const titleLeft = document.createElement("div");
  applyStyles(titleLeft, {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    minWidth: "0",
  });
  const leadingDot = document.createElement("span");
  applyStyles(leadingDot, {
    width: "6px",
    height: "6px",
    borderRadius: "50%",
    backgroundColor: "#111827",
    display: "inline-block",
    flexShrink: "0",
  });
  const title = document.createElement("span");
  title.textContent = "Personae crawler";
  applyStyles(title, {
    fontWeight: "600",
    fontSize: "12px",
    color: "#111827",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  });
  titleLeft.appendChild(leadingDot);
  titleLeft.appendChild(title);

  const statusDot = document.createElement("span");
  applyStyles(statusDot, {
    width: "8px",
    height: "8px",
    borderRadius: "50%",
    backgroundColor: "#22c55e",
    display: "inline-block",
    flexShrink: "0",
  });

  titleRow.appendChild(titleLeft);
  titleRow.appendChild(statusDot);

  // Divider.
  const divider = document.createElement("div");
  applyStyles(divider, {
    height: "1px",
    backgroundColor: "#e5e7eb",
    margin: "8px 0",
  });

  // Last pass row.
  const lastPassText = document.createElement("span");
  lastPassText.textContent = "Last pass: —";
  applyStyles(lastPassText, {
    display: "block",
    fontSize: "11px",
    color: "#6b7280",
    marginBottom: "8px",
  });

  // Buttons row.
  const btnRow = document.createElement("div");
  applyStyles(btnRow, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
  });

  const toggleButton = document.createElement("button");
  toggleButton.type = "button";
  toggleButton.textContent = "Pause";
  applyStyles(toggleButton, {
    flex: "1",
    height: "26px",
    border: "1px solid #d1d5db",
    borderRadius: "6px",
    backgroundColor: "#f9fafb",
    color: "#111827",
    fontSize: "12px",
    fontWeight: "500",
    cursor: "pointer",
    padding: "0 8px",
    fontFamily: "inherit",
  });
  toggleButton.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    handlers.onToggleEnabled();
  });

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.textContent = "×";
  closeButton.setAttribute("aria-label", "Collapse");
  applyStyles(closeButton, {
    width: "26px",
    height: "26px",
    border: "1px solid #d1d5db",
    borderRadius: "6px",
    backgroundColor: "#ffffff",
    color: "#6b7280",
    fontSize: "14px",
    lineHeight: "1",
    cursor: "pointer",
    padding: "0",
    fontFamily: "inherit",
    flexShrink: "0",
  });
  closeButton.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    handlers.onCollapse();
  });

  btnRow.appendChild(toggleButton);
  btnRow.appendChild(closeButton);

  root.appendChild(titleRow);
  root.appendChild(divider);
  root.appendChild(lastPassText);
  root.appendChild(btnRow);

  return { root, statusDot, lastPassText, toggleButton };
}

function buildCollapsedDot(onClick: () => void): HTMLDivElement {
  const dot = document.createElement("div");
  dot.id = DOT_ID;
  dot.setAttribute("role", "button");
  dot.setAttribute("aria-label", "Expand Personae crawler widget");
  applyStyles(dot, {
    position: "fixed",
    bottom: "16px",
    right: "16px",
    width: "24px",
    height: "24px",
    borderRadius: "50%",
    backgroundColor: "#111827",
    border: "1px solid #ffffff",
    boxShadow: "0 2px 6px rgba(0, 0, 0, 0.2)",
    zIndex: Z_INDEX,
    cursor: "pointer",
    pointerEvents: "auto",
  });
  dot.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick();
  });
  return dot;
}

function applyStyles(el: HTMLElement, styles: Record<string, string>): void {
  for (const [k, v] of Object.entries(styles)) {
    el.style.setProperty(toKebab(k), v, "important");
  }
}

function toKebab(s: string): string {
  return s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}
