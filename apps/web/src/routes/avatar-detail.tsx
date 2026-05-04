// apps/web/src/routes/avatar-detail.tsx
// Tabbed character workspace — Overview, Timeline, Memory, Images, Posts, Files.

import { useEffect, useState, type ReactElement } from "react";
import { Link, useParams } from "react-router-dom";
import type { AvatarState } from "@personae/types";
import { api, type AvatarBundle } from "../lib/api.js";
import { Tabs, type TabItem } from "../components/tabs.js";
import { TimelineSection } from "../components/timeline-section.js";
import { MemorySection } from "../components/memory-section.js";
import { ImageLibrary } from "../components/image-library.js";
import { StatePanel } from "../components/state-panel.js";
import { PostComposer } from "../components/post-composer.js";

type TabId = "overview" | "timeline" | "memory" | "images" | "posts" | "files";

const TABS: TabItem[] = [
  { id: "overview", label: "Overview" },
  { id: "timeline", label: "Timeline" },
  { id: "memory", label: "Memory" },
  { id: "images", label: "Images" },
  { id: "posts", label: "Posts" },
  { id: "files", label: "Files" },
];

const VALID_TABS = new Set<string>(TABS.map((t) => t.id));

function readTabFromHash(): TabId {
  const hash = typeof window !== "undefined" ? window.location.hash.slice(1) : "";
  return VALID_TABS.has(hash) ? (hash as TabId) : "overview";
}

export function AvatarDetail(): ReactElement {
  const { name = "" } = useParams<{ name: string }>();
  const [bundle, setBundle] = useState<AvatarBundle | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>(readTabFromHash);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getAvatar(name)
      .then(setBundle)
      .catch((e: unknown) => setError(String(e)));
  }, [name]);

  // Sync hash → activeTab on browser back/forward.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onHashChange = (): void => setActiveTab(readTabFromHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const onChangeTab = (id: string): void => {
    if (typeof window !== "undefined") window.location.hash = id;
    setActiveTab(id as TabId);
  };

  if (error !== null && bundle === null) return <div className="p-8 text-red-600">{error}</div>;
  if (bundle === null) return <div className="p-8">loading…</div>;

  return (
    <div className="p-8 max-w-5xl mx-auto">
      <Link to="/" className="text-sm text-gray-600 hover:underline">
        ← Back to dashboard
      </Link>
      <header className="mt-4 mb-6">
        <h1 className="text-2xl font-semibold">{bundle.identity.name}</h1>
        <p className="text-gray-600">{bundle.identity.tagline}</p>
      </header>

      <Tabs items={TABS} value={activeTab} onChange={onChangeTab} />

      <div className="mt-6">
        {activeTab === "overview" && <OverviewTab name={name} bundle={bundle} onNavigate={onChangeTab} />}
        {activeTab === "timeline" && <TimelineSection avatarName={name} />}
        {activeTab === "memory" && <MemorySection avatarName={name} />}
        {activeTab === "images" && <ImageLibrary avatarName={name} />}
        {activeTab === "posts" && <PostComposer avatarName={name} />}
        {activeTab === "files" && <FilesTab name={name} bundle={bundle} onUpdate={(b) => setBundle(b)} />}
      </div>
    </div>
  );
}

// ────────────── Overview tab ──────────────

interface OverviewTabProps {
  name: string;
  bundle: AvatarBundle;
  onNavigate: (id: string) => void;
}

function OverviewTab({ name, bundle, onNavigate }: OverviewTabProps): ReactElement {
  const [state, setState] = useState<AvatarState | null>(null);

  useEffect(() => {
    api
      .getState(name)
      .then(setState)
      .catch(() => setState(null));
  }, [name]);

  return (
    <div className="space-y-6">
      <section>
        <h2 className="text-sm font-medium text-gray-500">Identity</h2>
        <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <div>
            <dt className="text-gray-500">Timezone</dt>
            <dd>{bundle.identity.timezone}</dd>
          </div>
          <div>
            <dt className="text-gray-500">Locale</dt>
            <dd>{bundle.identity.locale}</dd>
          </div>
          <div>
            <dt className="text-gray-500">Created</dt>
            <dd>{new Date(bundle.identity.created_at).toLocaleString()}</dd>
          </div>
          <div>
            <dt className="text-gray-500">Updated</dt>
            <dd>{new Date(bundle.identity.updated_at).toLocaleString()}</dd>
          </div>
        </dl>
      </section>

      <section>
        <h2 className="text-sm font-medium text-gray-500">Current state</h2>
        {state === null ? (
          <p className="mt-2 text-gray-500 italic">Loading state…</p>
        ) : (
          <div className="mt-2 grid grid-cols-3 gap-4 text-sm">
            <StateField label="Mood" value={state.mood} />
            <StateField label="Activity" value={state.activity} />
            <StateField label="Location" value={state.location} />
          </div>
        )}
        <p className="mt-2 text-xs text-gray-500">
          {state !== null && state.last_updated.length > 0
            ? `Last updated ${new Date(state.last_updated).toLocaleString()}`
            : "No state recorded yet."}
        </p>
        <button
          className="mt-3 px-3 py-1 text-sm border rounded hover:bg-gray-50"
          onClick={() => onNavigate("files")}
        >
          Edit raw files →
        </button>
      </section>

      <section>
        <h2 className="text-sm font-medium text-gray-500">Quick actions</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            className="px-3 py-1 text-sm border rounded hover:bg-gray-50"
            onClick={() => onNavigate("timeline")}
          >
            + Add timeline event
          </button>
          <button
            className="px-3 py-1 text-sm border rounded hover:bg-gray-50"
            onClick={() => onNavigate("memory")}
          >
            + Add memory entry
          </button>
          <button
            className="px-3 py-1 text-sm border rounded hover:bg-gray-50"
            onClick={() => onNavigate("images")}
          >
            Upload image
          </button>
          <button
            className="px-3 py-1 text-sm border rounded hover:bg-gray-50"
            onClick={() => onNavigate("posts")}
          >
            Compose draft post
          </button>
        </div>
      </section>
    </div>
  );
}

function StateField({ label, value }: { label: string; value: string | null }): ReactElement {
  return (
    <div>
      <dt className="text-gray-500">{label}</dt>
      <dd className="font-medium">
        {value !== null && value.length > 0 ? value : <span className="italic text-gray-400">—</span>}
      </dd>
    </div>
  );
}

// ────────────── Files tab (the original 3-tab editor + StatePanel) ──────────────

interface FilesTabProps {
  name: string;
  bundle: AvatarBundle;
  onUpdate: (b: AvatarBundle) => void;
}

type FileTab = "persona" | "voice" | "flux";

function FilesTab({ name, bundle, onUpdate }: FilesTabProps): ReactElement {
  const [activeFile, setActiveFile] = useState<FileTab>("persona");
  const [edits, setEdits] = useState<{ persona: string; voice: string; flux: string }>({
    persona: bundle.persona,
    voice: bundle.voice,
    flux: bundle.flux,
  });
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = edits[activeFile] !== bundle[activeFile];

  const save = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    try {
      const patch = { [activeFile]: edits[activeFile] };
      const updated = await api.patchAvatar(name, patch);
      onUpdate(updated);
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
    <div className="space-y-6">
      <section>
        <h2 className="text-sm font-medium text-gray-500">Daily state</h2>
        <div className="mt-2">
          <StatePanel avatarName={name} />
        </div>
      </section>

      <section>
        <h2 className="text-sm font-medium text-gray-500">Raw markdown files</h2>
        <p className="mt-1 text-xs text-gray-500">
          Advanced editing. The persona.md AUTO block is regenerated when you toggle "include in persona.md"
          on events or memory entries — your edits there will be overwritten on next mutation. Edit the
          OPERATOR block freely.
        </p>
        <div className="mt-3 border-b flex gap-4">
          {(["persona", "voice", "flux"] as FileTab[]).map((f) => (
            <button
              key={f}
              className={`pb-2 text-sm ${
                activeFile === f ? "border-b-2 border-blue-600 font-medium" : "text-gray-600"
              }`}
              onClick={() => setActiveFile(f)}
            >
              {f}.md
            </button>
          ))}
        </div>
        <div className="mt-4">
          <textarea
            className="w-full h-96 border rounded p-3 font-mono text-sm"
            value={edits[activeFile]}
            onChange={(e) => setEdits({ ...edits, [activeFile]: e.target.value })}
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
          {error !== null && <span className="text-red-600 text-sm">{error}</span>}
        </div>
      </section>
    </div>
  );
}
