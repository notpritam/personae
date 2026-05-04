// apps/web/src/routes/avatar-wizard.tsx
// 5-step avatar creation wizard: identity → backstory → voice → face → schedule → review.
// Phase 1 only persists identity + backstory (PersonaInput). Voice/face/schedule are
// placeholder steps that collect intent for later phases.

import { useRef, useState, type ReactElement } from "react";
import { useNavigate } from "react-router-dom";
import { ChatPanel, type BackstoryDraft, type ChatPanelHandle } from "../components/chat-panel.js";
import { api } from "../lib/api.js";

type Step = "identity" | "backstory" | "voice" | "face" | "schedule" | "review";

interface WizardState {
  name: string;
  tagline: string;
  born: string;
  family: string;
  what_they_do_online: string;
  forbidden_topics_raw: string;
}

const initialState: WizardState = {
  name: "",
  tagline: "",
  born: "",
  family: "",
  what_they_do_online: "",
  forbidden_topics_raw: "",
};

function parseForbidden(raw: string): string[] {
  return raw
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

function buildNotesMessage(state: WizardState): string {
  const lines: string[] = [];
  if (state.born.trim().length > 0) lines.push(`- Born: ${state.born.trim()}`);
  if (state.family.trim().length > 0) lines.push(`- Family: ${state.family.trim()}`);
  if (state.what_they_do_online.trim().length > 0)
    lines.push(`- What they do online: ${state.what_they_do_online.trim()}`);
  const forbidden = parseForbidden(state.forbidden_topics_raw);
  if (forbidden.length > 0) lines.push(`- Forbidden topics: ${forbidden.join(", ")}`);
  return `Update the draft to incorporate these notes:\n${lines.join("\n")}`;
}

export function AvatarWizard(): ReactElement {
  const [step, setStep] = useState<Step>("identity");
  const [state, setState] = useState<WizardState>(initialState);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chatRef = useRef<ChatPanelHandle | null>(null);
  const navigate = useNavigate();

  const set = <K extends keyof WizardState>(key: K, value: WizardState[K]): void => {
    setState((prev) => ({ ...prev, [key]: value }));
  };

  const onApplyDraft = (draft: BackstoryDraft): void => {
    // Wizard persists family + what_they_do_online directly. The free-form `backstory`
    // text remains visible in the chat history as inspiration; PersonaInput has no
    // separate field for it.
    setState((prev) => ({
      ...prev,
      family: draft.family,
      what_they_do_online: draft.what_they_do_online,
    }));
  };

  if (step === "identity") {
    const nameOk = state.name.length >= 1 && state.name.length <= 50;
    const taglineOk = state.tagline.length >= 1 && state.tagline.length <= 120;
    const canContinue = nameOk && taglineOk;
    return (
      <div className="p-8 max-w-xl mx-auto">
        <h1 className="text-2xl font-semibold">Identity</h1>
        <p className="mt-2 text-gray-600">Step 1 of 5 — what is your avatar called?</p>
        <div className="mt-6 space-y-4">
          <label className="block">
            <span className="block text-sm font-medium">Name (1-50 chars)</span>
            <input
              className="mt-1 w-full border rounded px-3 py-2"
              type="text"
              maxLength={50}
              value={state.name}
              onChange={(e) => set("name", e.target.value)}
            />
          </label>
          <label className="block">
            <span className="block text-sm font-medium">Tagline (1-120 chars)</span>
            <input
              className="mt-1 w-full border rounded px-3 py-2"
              type="text"
              maxLength={120}
              value={state.tagline}
              onChange={(e) => set("tagline", e.target.value)}
            />
          </label>
        </div>
        <div className="mt-6 flex gap-2">
          <button
            className="px-4 py-2 bg-blue-600 text-white rounded disabled:bg-gray-300"
            onClick={() => setStep("backstory")}
            disabled={!canContinue}
          >
            Continue
          </button>
        </div>
      </div>
    );
  }

  if (step === "backstory") {
    const forbidden = parseForbidden(state.forbidden_topics_raw);
    const bornOk = state.born.trim().length > 0;
    const familyOk = state.family.length <= 500;
    const wtdoOk = state.what_they_do_online.length <= 500;
    const forbiddenOk = forbidden.length >= 1;
    const canContinue = bornOk && familyOk && wtdoOk && forbiddenOk;
    return (
      <div className="p-8 max-w-6xl mx-auto">
        <h1 className="text-2xl font-semibold">Backstory</h1>
        <p className="mt-2 text-gray-600">
          Step 2 of 5 — facts the persona never forgets. Iterate with Claude on the right; click "Use this
          draft" to fill family + online life on the left. Born and forbidden topics are still your call.
        </p>
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-4">
            <label className="block">
              <span className="block text-sm font-medium">Born (e.g. "March 2004, Tampa FL")</span>
              <input
                className="mt-1 w-full border rounded px-3 py-2"
                type="text"
                value={state.born}
                onChange={(e) => set("born", e.target.value)}
              />
            </label>
            <label className="block">
              <span className="block text-sm font-medium">Family (optional, max 500)</span>
              <textarea
                className="mt-1 w-full border rounded px-3 py-2"
                rows={3}
                maxLength={500}
                value={state.family}
                onChange={(e) => set("family", e.target.value)}
              />
            </label>
            <label className="block">
              <span className="block text-sm font-medium">What they do online (optional, max 500)</span>
              <textarea
                className="mt-1 w-full border rounded px-3 py-2"
                rows={3}
                maxLength={500}
                value={state.what_they_do_online}
                onChange={(e) => set("what_they_do_online", e.target.value)}
              />
            </label>
            <label className="block">
              <span className="block text-sm font-medium">
                Forbidden topics (comma-separated, at least one)
              </span>
              <input
                className="mt-1 w-full border rounded px-3 py-2"
                type="text"
                placeholder="politics, weight, religion"
                value={state.forbidden_topics_raw}
                onChange={(e) => set("forbidden_topics_raw", e.target.value)}
              />
              {forbidden.length > 0 && (
                <span className="block mt-1 text-xs text-gray-500">Parsed: {forbidden.join(" / ")}</span>
              )}
            </label>
            <button
              className="w-full px-3 py-2 border border-blue-600 text-blue-700 rounded text-sm hover:bg-blue-50 disabled:border-gray-300 disabled:text-gray-400 disabled:hover:bg-transparent"
              onClick={() => chatRef.current?.sendUserMessage(buildNotesMessage(state))}
              disabled={
                state.born.trim().length === 0 &&
                state.family.trim().length === 0 &&
                state.what_they_do_online.trim().length === 0 &&
                forbidden.length === 0
              }
            >
              Send these notes to Claude →
            </button>
            <p className="text-xs text-gray-500">
              Pushes whatever you've typed into the chat as a turn — ask Claude to incorporate it into the
              draft. Faster than retyping in the chat.
            </p>
          </div>
          <ChatPanel ref={chatRef} name={state.name} tagline={state.tagline} onApply={onApplyDraft} />
        </div>
        <div className="mt-6 flex gap-2">
          <button className="px-4 py-2 border rounded" onClick={() => setStep("identity")}>
            Back
          </button>
          <button
            className="px-4 py-2 bg-blue-600 text-white rounded disabled:bg-gray-300"
            onClick={() => setStep("voice")}
            disabled={!canContinue}
          >
            Continue
          </button>
        </div>
      </div>
    );
  }

  if (step === "voice") {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <h1 className="text-2xl font-semibold">Voice</h1>
        <p className="mt-2 text-gray-600">Step 3 of 5</p>
        <div className="mt-6 p-4 border rounded bg-gray-50 text-sm text-gray-700">
          Voice cloning happens in Phase 2. For now, we save your avatar with a default voice rules template;
          you can edit voice.md later.
        </div>
        <div className="mt-6 flex gap-2">
          <button className="px-4 py-2 border rounded" onClick={() => setStep("backstory")}>
            Back
          </button>
          <button className="px-4 py-2 bg-blue-600 text-white rounded" onClick={() => setStep("face")}>
            Continue
          </button>
        </div>
      </div>
    );
  }

  if (step === "face") {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <h1 className="text-2xl font-semibold">Face</h1>
        <p className="mt-2 text-gray-600">Step 4 of 5</p>
        <div className="mt-6 p-4 border rounded bg-gray-50 text-sm text-gray-700">
          Face setup happens in Phase 2. For now, we save your avatar with a default flux template; edit
          flux.md later to add your descriptors.
        </div>
        <div className="mt-6 flex gap-2">
          <button className="px-4 py-2 border rounded" onClick={() => setStep("voice")}>
            Back
          </button>
          <button className="px-4 py-2 bg-blue-600 text-white rounded" onClick={() => setStep("schedule")}>
            Continue
          </button>
        </div>
      </div>
    );
  }

  if (step === "schedule") {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <h1 className="text-2xl font-semibold">Schedule</h1>
        <p className="mt-2 text-gray-600">Step 5 of 5</p>
        <div className="mt-6 p-4 border rounded bg-gray-50 text-sm text-gray-700">
          Scheduling becomes active in Phase 4. For now, we save the avatar without a schedule.
        </div>
        <div className="mt-6 flex gap-2">
          <button className="px-4 py-2 border rounded" onClick={() => setStep("face")}>
            Back
          </button>
          <button className="px-4 py-2 bg-blue-600 text-white rounded" onClick={() => setStep("review")}>
            Continue
          </button>
        </div>
      </div>
    );
  }

  // step === "review"
  const forbidden = parseForbidden(state.forbidden_topics_raw);
  const onSave = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    try {
      await api.createAvatar({
        name: state.name,
        tagline: state.tagline,
        born: state.born,
        family: state.family.length > 0 ? state.family : undefined,
        what_they_do_online: state.what_they_do_online.length > 0 ? state.what_they_do_online : undefined,
        forbidden_topics: forbidden,
      });
      navigate("/avatars/" + encodeURIComponent(state.name));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-8 max-w-xl mx-auto">
      <h1 className="text-2xl font-semibold">Review</h1>
      <p className="mt-2 text-gray-600">Confirm and save your avatar.</p>
      <dl className="mt-6 space-y-3 text-sm">
        <div>
          <dt className="font-medium text-gray-500">Name</dt>
          <dd>{state.name}</dd>
        </div>
        <div>
          <dt className="font-medium text-gray-500">Tagline</dt>
          <dd>{state.tagline}</dd>
        </div>
        <div>
          <dt className="font-medium text-gray-500">Born</dt>
          <dd>{state.born}</dd>
        </div>
        {state.family.length > 0 && (
          <div>
            <dt className="font-medium text-gray-500">Family</dt>
            <dd className="whitespace-pre-wrap">{state.family}</dd>
          </div>
        )}
        {state.what_they_do_online.length > 0 && (
          <div>
            <dt className="font-medium text-gray-500">What they do online</dt>
            <dd className="whitespace-pre-wrap">{state.what_they_do_online}</dd>
          </div>
        )}
        <div>
          <dt className="font-medium text-gray-500">Forbidden topics</dt>
          <dd>
            <ul className="list-disc list-inside">
              {forbidden.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>
      {error !== null && (
        <div className="mt-4 p-3 border border-red-300 rounded bg-red-50 text-sm text-red-700">{error}</div>
      )}
      <div className="mt-6 flex gap-2">
        <button className="px-4 py-2 border rounded" onClick={() => setStep("schedule")} disabled={saving}>
          Back
        </button>
        <button
          className="px-4 py-2 bg-blue-600 text-white rounded disabled:bg-gray-300"
          onClick={onSave}
          disabled={saving}
        >
          {saving ? "Saving…" : "Save avatar"}
        </button>
      </div>
    </div>
  );
}
