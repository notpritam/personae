// extension/src/background/services/tab-validator.ts
// Periodic validator that pings each open worker tab to confirm its content
// script reports the same participant_name we claimed it for. Mismatches and
// non-responsive tabs are closed; thread-tab-manager.onRemoved cleans up the
// map, and the next inbox_list_snapshot respawns the sender.

import { log } from "../../shared/logger.js";

const VALIDATE_ALARM = "personae-tab-validator";
const VALIDATE_INTERVAL_MIN = 1; // 60s
const RUNTIME_MSG_VERIFY = "verify_open_thread";

// Tabs that have failed validation this run get one more chance before close.
const FAIL_GRACE = 1;
const failCount = new Map<number, number>();

export const TAB_VALIDATOR_ALARM = VALIDATE_ALARM;

export interface TabValidatorDeps {
  listWorkerTabs: () => Array<{ tabId: number; sender_name: string }>;
  closeWorkerTab: (tabId: number) => Promise<void>;
}

let deps: TabValidatorDeps | null = null;

export function startTabValidator(d: TabValidatorDeps): void {
  deps = d;
  void chrome.alarms.create(VALIDATE_ALARM, { periodInMinutes: VALIDATE_INTERVAL_MIN });
  log.info("tab-validator: alarm scheduled", { periodInMinutes: VALIDATE_INTERVAL_MIN });
}

export async function runValidationPass(): Promise<void> {
  if (deps === null) {
    log.warn("tab-validator: not initialized");
    return;
  }
  const records = deps.listWorkerTabs();
  log.info("tab-validator: pass", { count: records.length });
  for (const { tabId, sender_name } of records) {
    try {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab) {
        log.info("tab-validator: tab gone, will be cleaned up by onRemoved", { tabId, sender_name });
        failCount.delete(tabId);
        continue;
      }
      const resp = (await chrome.tabs.sendMessage(tabId, { kind: RUNTIME_MSG_VERIFY }).catch(() => null)) as {
        open_participant_name?: string | null;
      } | null;
      if (resp === null) {
        log.warn("tab-validator: no response from content script", { tabId, sender_name });
        await bumpFailureOrClose(tabId, sender_name, "no_response");
        continue;
      }
      const open = (resp.open_participant_name ?? "").trim().toLowerCase();
      const claimed = sender_name.trim().toLowerCase();
      if (open.length === 0) {
        log.warn("tab-validator: open participant not yet readable", { tabId, sender_name });
        // Likely still loading — don't penalize yet.
        continue;
      }
      if (open !== claimed) {
        log.warn("tab-validator: mismatch — closing tab", {
          tabId,
          claimed: sender_name,
          open: resp.open_participant_name,
        });
        await deps.closeWorkerTab(tabId);
        failCount.delete(tabId);
        continue;
      }
      // Healthy.
      failCount.delete(tabId);
    } catch (err) {
      log.warn("tab-validator: pass threw", { tabId, sender_name, err: String(err) });
    }
  }
}

async function bumpFailureOrClose(tabId: number, sender_name: string, reason: string): Promise<void> {
  if (deps === null) return;
  const current = failCount.get(tabId) ?? 0;
  if (current >= FAIL_GRACE) {
    log.warn("tab-validator: exceeded grace, closing", { tabId, sender_name, reason });
    await deps.closeWorkerTab(tabId);
    failCount.delete(tabId);
    return;
  }
  failCount.set(tabId, current + 1);
  log.info("tab-validator: grace bump", { tabId, sender_name, fails: current + 1 });
}
