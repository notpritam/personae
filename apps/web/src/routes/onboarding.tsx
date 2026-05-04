// apps/web/src/routes/onboarding.tsx
// Optional setup wizard: welcome → API keys → preferences. All fields optional in v1.

import { useEffect, useState, type ReactElement } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api.js";

export function Onboarding(): ReactElement {
  const [step, setStep] = useState<"welcome" | "keys" | "prefs">("welcome");
  const [el, setEl] = useState("");
  const [rep, setRep] = useState("");
  const [hil, setHil] = useState<"on" | "off">("on");
  const [saving, setSaving] = useState(false);
  const navigate = useNavigate();

  // Pre-fill with whatever's already saved so the operator can revisit and edit.
  useEffect(() => {
    api.getConfig().then((cfg) => {
      setEl(cfg.api_keys.elevenlabs ?? "");
      setRep(cfg.api_keys.replicate ?? "");
      setHil(cfg.preferences.hil_default);
    });
  }, []);

  if (step === "welcome") {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <h1 className="text-2xl font-semibold">Welcome to Personae</h1>
        <p className="mt-2 text-gray-600">
          Personae runs AI personas on your own machine. You can optionally set up API keys for ElevenLabs
          (voice) and Replicate (image generation) — they're only needed when you want to generate content.
          Skip if you just want to author personas; you can come back later.
        </p>
        <div className="mt-6 flex gap-2">
          <button className="px-4 py-2 bg-blue-600 text-white rounded" onClick={() => setStep("keys")}>
            Continue
          </button>
          <button className="px-4 py-2 border rounded" onClick={() => navigate("/")}>
            Skip — go to dashboard
          </button>
        </div>
      </div>
    );
  }

  if (step === "keys") {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <h1 className="text-2xl font-semibold">API Keys</h1>
        <p className="mt-1 text-sm text-gray-600">Both optional. Add now or any time later from Settings.</p>
        <div className="mt-4 space-y-4">
          <label className="block">
            <span className="block text-sm font-medium">ElevenLabs API key (optional)</span>
            <input
              className="mt-1 w-full border rounded px-3 py-2"
              type="password"
              value={el}
              onChange={(e) => setEl(e.target.value)}
              placeholder="leave empty to skip"
            />
          </label>
          <label className="block">
            <span className="block text-sm font-medium">Replicate API token (optional)</span>
            <input
              className="mt-1 w-full border rounded px-3 py-2"
              type="password"
              value={rep}
              onChange={(e) => setRep(e.target.value)}
              placeholder="leave empty to skip"
            />
          </label>
        </div>
        <div className="mt-6 flex gap-2">
          <button className="px-4 py-2 border rounded" onClick={() => setStep("welcome")}>
            Back
          </button>
          <button className="px-4 py-2 bg-blue-600 text-white rounded" onClick={() => setStep("prefs")}>
            Continue
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-xl mx-auto">
      <h1 className="text-2xl font-semibold">Preferences</h1>
      <label className="mt-4 block">
        <span className="block text-sm font-medium">Human-in-loop default</span>
        <select
          className="mt-1 border rounded px-3 py-2 w-full"
          value={hil}
          onChange={(e) => setHil(e.target.value as "on" | "off")}
        >
          <option value="on">On (recommended) — operator approves every outbound message</option>
          <option value="off">Off — auto-send</option>
        </select>
      </label>
      <div className="mt-6 flex gap-2">
        <button className="px-4 py-2 border rounded" onClick={() => setStep("keys")}>
          Back
        </button>
        <button
          className="px-4 py-2 bg-blue-600 text-white rounded disabled:bg-gray-300"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            try {
              await api.putConfig({
                api_keys: { elevenlabs: el || null, replicate: rep || null },
                preferences: { hil_default: hil, backend_port: 7878 },
              });
              navigate("/");
            } finally {
              setSaving(false);
            }
          }}
        >
          {saving ? "Saving…" : "Save and finish"}
        </button>
      </div>
    </div>
  );
}
