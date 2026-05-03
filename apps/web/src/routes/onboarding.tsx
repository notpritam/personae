// apps/web/src/routes/onboarding.tsx
// 3-screen onboarding wizard: welcome → API keys → preferences.

import { useState, type ReactElement } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api.js";

interface OnboardingProps {
  onDone: () => void;
}

export function Onboarding({ onDone }: OnboardingProps): ReactElement {
  const [step, setStep] = useState<"welcome" | "keys" | "prefs">("welcome");
  const [el, setEl] = useState("");
  const [rep, setRep] = useState("");
  const [hil, setHil] = useState<"on" | "off">("on");
  const navigate = useNavigate();

  if (step === "welcome") {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <h1 className="text-2xl font-semibold">Welcome to Personae</h1>
        <p className="mt-2 text-gray-600">
          Personae runs AI personas on your own machine. We need a few API keys to talk to ElevenLabs (voice)
          and Replicate (image generation). Claude Code uses your existing login.
        </p>
        <button className="mt-6 px-4 py-2 bg-blue-600 text-white rounded" onClick={() => setStep("keys")}>
          Continue
        </button>
      </div>
    );
  }

  if (step === "keys") {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <h1 className="text-2xl font-semibold">API Keys</h1>
        <div className="mt-4 space-y-4">
          <label className="block">
            <span className="block text-sm font-medium">ElevenLabs API key</span>
            <input
              className="mt-1 w-full border rounded px-3 py-2"
              type="password"
              value={el}
              onChange={(e) => setEl(e.target.value)}
            />
          </label>
          <label className="block">
            <span className="block text-sm font-medium">Replicate API token</span>
            <input
              className="mt-1 w-full border rounded px-3 py-2"
              type="password"
              value={rep}
              onChange={(e) => setRep(e.target.value)}
            />
          </label>
        </div>
        <div className="mt-6 flex gap-2">
          <button className="px-4 py-2 border rounded" onClick={() => setStep("welcome")}>
            Back
          </button>
          <button
            className="px-4 py-2 bg-blue-600 text-white rounded disabled:bg-gray-300"
            onClick={() => setStep("prefs")}
            disabled={!el || !rep}
          >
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
          className="px-4 py-2 bg-blue-600 text-white rounded"
          onClick={async () => {
            await api.putConfig({
              api_keys: { elevenlabs: el, replicate: rep },
              preferences: { hil_default: hil, backend_port: 7878 },
            });
            onDone();
            navigate("/");
          }}
        >
          Finish
        </button>
      </div>
    </div>
  );
}
