// extension/src/popup/popup.tsx
// Status + pairing UI for the Personae browser extension.

import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { getSecret, setSecret } from "../shared/storage.js";

function Popup(): React.JSX.Element {
  const [state, setStateLocal] = useState<string>("disconnected");
  const [secret, setSecretLocal] = useState<string>("");
  const [stored, setStored] = useState<string | null>(null);

  useEffect(() => {
    void getSecret().then(setStored);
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
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Popup />);
