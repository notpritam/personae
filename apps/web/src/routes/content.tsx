// apps/web/src/routes/content.tsx
// Content surface — cross-platform composer / library / files / memory / timeline
// with ?tab= deep-linking and a visual platform filter (real filtering ships in
// Phase 8 once the underlying components accept a platform prop).

import { useEffect, useMemo, useState, type ReactElement } from "react";
import { useSearchParams } from "react-router-dom";
import { useAppShell } from "../components/app-shell.js";
import { useConnectors } from "../hooks/use-connectors.js";
import { PlatformFilter } from "../components/platform-filter.js";
import { PostComposer } from "../components/post-composer.js";
import { ImageLibrary } from "../components/image-library.js";
import { MemorySection } from "../components/memory-section.js";
import { TimelineSection } from "../components/timeline-section.js";
import { StatePanel } from "../components/state-panel.js";
import { api, type AvatarBundle, type Platform } from "../lib/api.js";

type TabId = "posts" | "images" | "files" | "memory" | "timeline";

const TABS: ReadonlyArray<{ id: TabId; label: string }> = [
  { id: "posts", label: "Posts" },
  { id: "images", label: "Images" },
  { id: "files", label: "Files" },
  { id: "memory", label: "Memory" },
  { id: "timeline", label: "Timeline" },
];

const VALID_TABS = new Set<string>(TABS.map((t) => t.id));

function parseTab(raw: string | null): TabId {
  if (raw !== null && VALID_TABS.has(raw)) return raw as TabId;
  return "posts";
}

export function Content(): ReactElement {
  const { selectedAvatar } = useAppShell();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: TabId = parseTab(searchParams.get("tab"));

  const { connectors } = useConnectors(selectedAvatar);
  const liveConnectors = useMemo(() => connectors.filter((c) => c.connected), [connectors]);
  const available = useMemo<Platform[]>(() => liveConnectors.map((c) => c.platform), [liveConnectors]);
  const [selectedPlatforms, setSelectedPlatforms] = useState<Set<Platform>>(() => new Set());

  // Re-sync filter chips when the set of live connectors changes.
  useEffect(() => {
    setSelectedPlatforms(new Set(available));
  }, [available.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  // Avatar bundle — needed by the Files panel; fetched once per persona.
  const [bundle, setBundle] = useState<AvatarBundle | null>(null);
  const [bundleError, setBundleError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedAvatar === null) {
      setBundle(null);
      setBundleError(null);
      return;
    }
    let cancelled = false;
    setBundle(null);
    setBundleError(null);
    api
      .getAvatar(selectedAvatar)
      .then((b) => {
        if (cancelled) return;
        setBundle(b);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setBundleError(String(e));
      });
    return (): void => {
      cancelled = true;
    };
  }, [selectedAvatar]);

  const onChangeTab = (id: TabId): void => {
    const next = new URLSearchParams(searchParams);
    next.set("tab", id);
    setSearchParams(next, { replace: true });
  };

  if (selectedAvatar === null) {
    return <div className="p-8">Pick a persona first.</div>;
  }

  return (
    <div className="p-8 max-w-5xl mx-auto">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold">Content</h1>
        <p className="text-sm text-gray-600">
          Compose, schedule, and curate posts, images, memory and timeline for @{selectedAvatar}.
        </p>
      </header>

      <section className="mb-6 flex items-start gap-4 flex-wrap">
        <PlatformFilter available={available} selected={selectedPlatforms} onChange={setSelectedPlatforms} />
        {available.length > 0 && (
          <p className="text-xs text-gray-500 mt-1">Filter applied to: Posts, Timeline (wires in Phase 8)</p>
        )}
        {available.length === 0 && <p className="text-xs text-gray-500 mt-1">No platforms connected yet.</p>}
      </section>

      <nav className="border-b border-gray-200 flex gap-6 mb-6">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onChangeTab(t.id)}
            className={`pb-2 text-sm transition-colors ${
              activeTab === t.id
                ? "border-b-2 border-blue-600 font-medium text-blue-700"
                : "text-gray-600 hover:text-gray-900"
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <div>
        {activeTab === "posts" && <PostComposer avatarName={selectedAvatar} />}
        {activeTab === "images" && <ImageLibrary avatarName={selectedAvatar} />}
        {activeTab === "files" && (
          <FilesPanelWrapper
            name={selectedAvatar}
            bundle={bundle}
            bundleError={bundleError}
            onUpdate={setBundle}
          />
        )}
        {activeTab === "memory" && <MemorySection avatarName={selectedAvatar} />}
        {activeTab === "timeline" && <TimelineSection avatarName={selectedAvatar} />}
      </div>
    </div>
  );
}

// ────────────── Files panel ──────────────

interface FilesPanelWrapperProps {
  name: string;
  bundle: AvatarBundle | null;
  bundleError: string | null;
  onUpdate: (b: AvatarBundle) => void;
}

function FilesPanelWrapper({ name, bundle, bundleError, onUpdate }: FilesPanelWrapperProps): ReactElement {
  if (bundleError !== null && bundle === null) {
    return <div className="text-red-600 text-sm">{bundleError}</div>;
  }
  if (bundle === null) {
    return <div className="text-sm text-gray-500">loading…</div>;
  }
  return <FilesPanel name={name} bundle={bundle} onUpdate={onUpdate} />;
}

interface FilesPanelProps {
  name: string;
  bundle: AvatarBundle;
  onUpdate: (b: AvatarBundle) => void;
}

type FileTab = "persona" | "voice" | "flux";

function FilesPanel({ name, bundle, onUpdate }: FilesPanelProps): ReactElement {
  const [activeFile, setActiveFile] = useState<FileTab>("persona");
  const [edits, setEdits] = useState<{
    persona: string;
    voice: string;
    flux: string;
  }>({
    persona: bundle.persona,
    voice: bundle.voice,
    flux: bundle.flux,
  });
  const [saving, setSaving] = useState<boolean>(false);
  const [savedFlash, setSavedFlash] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Keep local edits in sync when a new bundle arrives (e.g., persona switch).
  useEffect(() => {
    setEdits({
      persona: bundle.persona,
      voice: bundle.voice,
      flux: bundle.flux,
    });
  }, [bundle]);

  const dirty = edits[activeFile] !== bundle[activeFile];

  const save = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    try {
      const patch = { [activeFile]: edits[activeFile] };
      const updated = await api.patchAvatar(name, patch);
      onUpdate(updated);
      setEdits({
        persona: updated.persona,
        voice: updated.voice,
        flux: updated.flux,
      });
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
              type="button"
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
            type="button"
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
