// apps/web/src/routes/avatar-detail.tsx
// Read + edit avatar persona.md / voice.md / flux.md via three tabs.

import { useEffect, useState, type ReactElement } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type AvatarBundle } from "../lib/api.js";

type Tab = "persona" | "voice" | "flux";

export function AvatarDetail(): ReactElement {
  const { name = "" } = useParams<{ name: string }>();
  const [bundle, setBundle] = useState<AvatarBundle | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>("persona");
  const [edits, setEdits] = useState<{ persona: string; voice: string; flux: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getAvatar(name)
      .then((b) => {
        setBundle(b);
        setEdits({ persona: b.persona, voice: b.voice, flux: b.flux });
      })
      .catch((e: unknown) => setError(String(e)));
  }, [name]);

  if (error && !bundle) return <div className="p-8 text-red-600">{error}</div>;
  if (!bundle || !edits) return <div className="p-8">loading…</div>;

  const dirty = edits[activeTab] !== bundle[activeTab];

  const save = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    try {
      const patch = { [activeTab]: edits[activeTab] };
      const updated = await api.patchAvatar(name, patch);
      setBundle(updated);
      setEdits({ persona: updated.persona, voice: updated.voice, flux: updated.flux });
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2000);
    } catch (e: unknown) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <Link to="/" className="text-sm text-gray-600 hover:underline">
        ← Back to dashboard
      </Link>
      <h1 className="text-2xl font-semibold mt-4">{bundle.identity.name}</h1>
      <p className="text-gray-600">{bundle.identity.tagline}</p>

      <div className="mt-6 border-b flex gap-4">
        {(["persona", "voice", "flux"] as Tab[]).map((tab) => (
          <button
            key={tab}
            className={`pb-2 ${activeTab === tab ? "border-b-2 border-blue-600 font-medium" : "text-gray-600"}`}
            onClick={() => setActiveTab(tab)}
          >
            {tab}.md
          </button>
        ))}
      </div>

      <div className="mt-4">
        <textarea
          className="w-full h-96 border rounded p-3 font-mono text-sm"
          value={edits[activeTab]}
          onChange={(e) => setEdits({ ...edits, [activeTab]: e.target.value })}
        />
      </div>

      <div className="mt-3 flex items-center gap-3">
        <button
          className="px-4 py-2 bg-blue-600 text-white rounded disabled:bg-gray-300"
          onClick={() => void save()}
          disabled={!dirty || saving}
        >
          {saving ? "Saving…" : "Save"}
        </button>
        {savedFlash && <span className="text-green-600 text-sm">Saved ✓</span>}
        {error && <span className="text-red-600 text-sm">{error}</span>}
      </div>
    </div>
  );
}
