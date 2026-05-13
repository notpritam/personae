// extension/src/popup/popup.tsx
// Status + pairing UI for the Personae browser extension, plus the
// main-tabs reload-interval control.

import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { getSecret, setSecret } from "../shared/storage.js";

const PRESET_INTERVALS = [
  { label: "Off", minutes: 0 },
  { label: "5 min", minutes: 5 },
  { label: "10 min", minutes: 10 },
  { label: "15 min", minutes: 15 },
  { label: "30 min", minutes: 30 },
  { label: "60 min", minutes: 60 },
];

function Popup(): React.JSX.Element {
  const [state, setStateLocal] = useState<string>("disconnected");
  const [secret, setSecretLocal] = useState<string>("");
  const [stored, setStored] = useState<string | null>(null);
  const [reloadMin, setReloadMin] = useState<number | null>(null);
  const [reloadBusy, setReloadBusy] = useState(false);
  const [reloadMsg, setReloadMsg] = useState<string | null>(null);

  useEffect(() => {
    void getSecret().then(setStored);
    chrome.runtime.sendMessage({ kind: "get_reload_interval" }, (r: { minutes: number } | undefined) => {
      if (r) setReloadMin(r.minutes);
    });
    const tick = setInterval(() => {
      chrome.runtime.sendMessage({ kind: "get_state" }, (r: { state: string } | undefined) => {
        if (r) setStateLocal(r.state);
      });
    }, 500);
    return () => clearInterval(tick);
  }, []);

  async function save(): Promise<void> {
    if (!/^[0-9a-f]{64}$/.test(secret.trim())) {
      alert("Secret must be 64 hex chars (from `personae extension:pair`)");
      return;
    }
    await setSecret(secret.trim());
    await chrome.runtime.sendMessage({ kind: "rebind_secret" });
    setStored(secret.trim());
    setSecretLocal("");
  }

  function setInterval_(minutes: number): void {
    setReloadMin(minutes);
    chrome.runtime.sendMessage({ kind: "set_reload_interval", minutes });
  }

  function reloadNow(): void {
    setReloadBusy(true);
    setReloadMsg(null);
    chrome.runtime.sendMessage({ kind: "reload_main_tabs_now" }, (r: { reloaded?: number } | undefined) => {
      setReloadBusy(false);
      setReloadMsg(`Reloaded ${r?.reloaded ?? 0} tab(s)`);
      setTimeout(() => setReloadMsg(null), 2_500);
    });
  }

  function ensureNow(): void {
    setReloadBusy(true);
    setReloadMsg(null);
    chrome.runtime.sendMessage({ kind: "ensure_main_tabs_now" }, () => {
      setReloadBusy(false);
      setReloadMsg("Ensure pass done");
      setTimeout(() => setReloadMsg(null), 2_500);
    });
  }

  return (
    <div>
      <h3 style={{ margin: 0 }}>Personae Bridge</h3>
      <p>
        <span className={`dot ${state}`} />
        {state}
      </p>
      {stored ? (
        <p className="muted">
          Paired. Secret:{" "}
          <code>
            {stored.slice(0, 8)}…{stored.slice(-4)}
          </code>
        </p>
      ) : (
        <p className="muted">
          Not paired. Run <code>personae extension:pair</code> in your terminal, then paste the secret below.
        </p>
      )}
      <input
        value={secret}
        onChange={(e) => setSecretLocal(e.target.value)}
        placeholder="64-char hex secret"
      />
      <button onClick={() => void save()}>Pair</button>

      <hr className="sep" />
      <div className="section-title">Main tabs (home / inbox / comments)</div>
      <div className="muted small">
        The extension keeps these open and reloads them on the interval below to keep the data fresh.
      </div>
      <div className="row">
        <button onClick={ensureNow} disabled={reloadBusy} className="secondary">
          Ensure open
        </button>
        <button onClick={reloadNow} disabled={reloadBusy} className="secondary">
          Reload now
        </button>
      </div>

      <div className="section-title">Auto-reload interval</div>
      <div className="chips">
        {PRESET_INTERVALS.map((p) => (
          <button
            key={p.minutes}
            className={`chip ${reloadMin === p.minutes ? "active" : ""}`}
            onClick={() => setInterval_(p.minutes)}
          >
            {p.label}
          </button>
        ))}
      </div>
      {reloadMin !== null && (
        <div className="muted small">
          {reloadMin === 0 ? "Auto-reload OFF — manual only." : `Reloads every ${reloadMin} min.`}
        </div>
      )}
      {reloadMsg !== null && <div className="toast">{reloadMsg}</div>}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Popup />);
