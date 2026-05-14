// extension/src/content/status-widget.ts
// Tiny floating debug card pinned bottom-right of every Business Suite tab
// where the content script runs. Shows: WS state (green/red dot), tab role
// (Monitor / Worker / Home), last scrape activity (kind + count + time),
// total pushes for this tab's lifetime. Polls the SW every 2s for ws state.

import { log } from "../shared/logger.js";
import { extensionContextAlive } from "../shared/runtime-guard.js";

const WIDGET_ID = "personae-status-widget";
const DOT_GREEN = "#22c55e";
const DOT_RED = "#ef4444";
const DOT_GRAY = "#9ca3af";

export type Role = "monitor" | "worker" | "home" | "comments_monitor" | "unknown";
export type ActivityKind =
  | "inbox_list"
  | "thread_messages"
  | "home_snapshot"
  | "row_click"
  | "detail_ready"
  | "post_detail"
  | "post_refresh"
  | "comments_post_list"
  | "post_details_starting"
  | "post_details_done";

// WS-sent activity kinds — recordActivity bumps the pushes counter for these.
const WS_PUSH_KINDS: ReadonlySet<ActivityKind> = new Set<ActivityKind>([
  "thread_messages",
  "inbox_list",
  "home_snapshot",
  "post_detail",
]);

export interface StatusWidget {
  setRole(role: Role, subtitle?: string): void;
  recordActivity(kind: ActivityKind, detail?: string): void;
  recordError(detail: string): void;
}

interface State {
  role: Role;
  subtitle: string;
  wsState: string;
  totalPushes: number;
  lastActivity: { kind: ActivityKind | "error"; detail: string; at: number } | null;
}

function fmtTime(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
}

function applyStyles(el: HTMLElement, styles: Record<string, string>): void {
  for (const [k, v] of Object.entries(styles)) {
    el.style.setProperty(k, v, "important");
  }
}

export function mountStatusWidget(): StatusWidget {
  const state: State = {
    role: "unknown",
    subtitle: "",
    wsState: "?",
    totalPushes: 0,
    lastActivity: null,
  };

  // Build DOM
  let host: HTMLElement | null = null;
  let dot: HTMLElement | null = null;
  let title: HTMLElement | null = null;
  let subtitleEl: HTMLElement | null = null;
  let wsLine: HTMLElement | null = null;
  let activityLine: HTMLElement | null = null;
  let counterLine: HTMLElement | null = null;

  const build = (): void => {
    const existing = document.getElementById(WIDGET_ID);
    if (existing) existing.remove();

    host = document.createElement("div");
    host.id = WIDGET_ID;
    applyStyles(host, {
      position: "fixed",
      bottom: "16px",
      right: "16px",
      width: "260px",
      "z-index": "2147483000",
      "background-color": "#ffffff",
      border: "1px solid #e5e7eb",
      "border-radius": "12px",
      "box-shadow": "0 4px 14px rgba(0, 0, 0, 0.12)",
      "font-family": "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
      "font-size": "12px",
      color: "#111827",
      padding: "10px 12px",
      "line-height": "1.4",
      "pointer-events": "auto",
    });

    const titleRow = document.createElement("div");
    applyStyles(titleRow, {
      display: "flex",
      "align-items": "center",
      gap: "6px",
      "margin-bottom": "6px",
    });

    dot = document.createElement("span");
    applyStyles(dot, {
      width: "8px",
      height: "8px",
      "border-radius": "50%",
      "background-color": DOT_GRAY,
      "flex-shrink": "0",
    });

    title = document.createElement("span");
    applyStyles(title, { "font-weight": "600", "font-size": "13px" });
    title.textContent = "Personae";

    titleRow.appendChild(dot);
    titleRow.appendChild(title);
    host.appendChild(titleRow);

    subtitleEl = document.createElement("div");
    applyStyles(subtitleEl, { color: "#6b7280", "margin-bottom": "8px" });
    subtitleEl.textContent = "—";
    host.appendChild(subtitleEl);

    const divider = document.createElement("div");
    applyStyles(divider, {
      height: "1px",
      "background-color": "#f3f4f6",
      margin: "6px 0",
    });
    host.appendChild(divider);

    wsLine = document.createElement("div");
    applyStyles(wsLine, { color: "#4b5563", "margin-bottom": "4px" });
    host.appendChild(wsLine);

    activityLine = document.createElement("div");
    applyStyles(activityLine, { color: "#4b5563", "margin-bottom": "4px" });
    host.appendChild(activityLine);

    counterLine = document.createElement("div");
    applyStyles(counterLine, { color: "#9ca3af", "font-size": "11px" });
    host.appendChild(counterLine);

    document.body.appendChild(host);
    render();
  };

  const render = (): void => {
    if (!host || !dot || !title || !subtitleEl || !wsLine || !activityLine || !counterLine) return;
    // Dot color from WS state
    const dotColor =
      state.wsState === "connected" ? DOT_GREEN : state.wsState === "connecting" ? DOT_GRAY : DOT_RED;
    dot.style.setProperty("background-color", dotColor, "important");

    // Title — role + subtitle
    const roleLabel =
      state.role === "monitor"
        ? "Monitor"
        : state.role === "worker"
          ? "Worker"
          : state.role === "home"
            ? "Home"
            : "—";
    title.textContent = `Personae · ${roleLabel}`;
    subtitleEl.textContent = state.subtitle || "—";

    wsLine.textContent = `WS: ${state.wsState}`;

    if (state.lastActivity) {
      activityLine.textContent = `${state.lastActivity.kind}${state.lastActivity.detail ? " · " + state.lastActivity.detail : ""} · ${fmtTime(state.lastActivity.at)}`;
    } else {
      activityLine.textContent = "no activity yet";
    }

    counterLine.textContent = `pushes: ${state.totalPushes}`;
  };

  // Mount initially. If body isn't ready yet, wait.
  if (document.body) {
    build();
  } else {
    const onReady = (): void => {
      build();
      document.removeEventListener("DOMContentLoaded", onReady);
    };
    document.addEventListener("DOMContentLoaded", onReady);
  }

  // Re-mount watchdog. BS's SPA can wipe nodes during a route change;
  // observing document.body for child-list mutations is cheaper than the
  // previous 5s setInterval poll and reacts instantly.
  new MutationObserver(() => {
    if (host !== null && !document.body.contains(host)) {
      log.info("status-widget: re-mounting after SPA wipe");
      build();
    }
  }).observe(document.body, { childList: true, subtree: false });

  // Poll SW for WS state every 2s. Stops on extension context invalidation
  // so we don't burn CPU swallowing chrome.runtime errors forever.
  const statePoll = setInterval(() => {
    if (!extensionContextAlive()) {
      clearInterval(statePoll);
      return;
    }
    try {
      chrome.runtime.sendMessage({ kind: "get_state" }, (resp: { state?: string } | undefined) => {
        if (resp && typeof resp.state === "string") {
          state.wsState = resp.state;
          render();
        }
      });
    } catch {
      // SW may be temporarily gone; just skip this tick.
    }
  }, 2_000);

  return {
    setRole(role, subtitle): void {
      state.role = role;
      state.subtitle = subtitle ?? "";
      render();
    },
    recordActivity(kind, detail): void {
      state.lastActivity = { kind, detail: detail ?? "", at: Date.now() };
      if (WS_PUSH_KINDS.has(kind)) state.totalPushes += 1;
      render();
    },
    recordError(detail): void {
      state.lastActivity = { kind: "error", detail, at: Date.now() };
      render();
    },
  };
}
