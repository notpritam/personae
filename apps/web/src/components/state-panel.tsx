// apps/web/src/components/state-panel.tsx
// Self-contained editor for an avatar's daily-state snapshot (mood / activity /
// location). Fetches via api.getState on mount; sends only the changed fields
// to api.updateState (empty string → null clears the field). Optionally appends
// a "State change:" event to the timeline after a successful save.

import { useEffect, useState, type ReactElement } from "react";
import type { AvatarState } from "@personae/types";
import { api } from "../lib/api.js";

interface StatePanelProps {
  avatarName: string;
}

const MAX_LEN = 200;

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function toField(value: string | null): string {
  return value ?? "";
}

export function StatePanel({ avatarName }: StatePanelProps): ReactElement {
  const [state, setState] = useState<AvatarState | null>(null);
  const [mood, setMood] = useState("");
  const [activity, setActivity] = useState("");
  const [location, setLocation] = useState("");
  const [appendEvent, setAppendEvent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    api
      .getState(avatarName)
      .then((s) => {
        if (cancelled) return;
        setState(s);
        setMood(toField(s.mood));
        setActivity(toField(s.activity));
        setLocation(toField(s.location));
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setLoadError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [avatarName]);

  if (loading) return <p className="text-gray-500 text-sm">loading…</p>;
  if (loadError !== null && state === null) {
    return (
      <div className="p-2 border border-red-300 rounded bg-red-50 text-xs text-red-700">{loadError}</div>
    );
  }
  if (state === null) return <p className="text-gray-500 text-sm">No state available.</p>;

  const originalMood = toField(state.mood);
  const originalActivity = toField(state.activity);
  const originalLocation = toField(state.location);
  const dirty = mood !== originalMood || activity !== originalActivity || location !== originalLocation;

  const onSave = async (): Promise<void> => {
    setSaving(true);
    setSaveError(null);
    try {
      const patch: Parameters<typeof api.updateState>[1] = {};
      if (mood !== originalMood) patch.mood = mood.length > 0 ? mood : null;
      if (activity !== originalActivity) patch.activity = activity.length > 0 ? activity : null;
      if (location !== originalLocation) patch.location = location.length > 0 ? location : null;
      const updated = await api.updateState(avatarName, patch);
      setState(updated);
      setMood(toField(updated.mood));
      setActivity(toField(updated.activity));
      setLocation(toField(updated.location));
      if (appendEvent) {
        const parts: string[] = [];
        if (patch.mood !== undefined) parts.push(`mood=${patch.mood ?? "(cleared)"}`);
        if (patch.activity !== undefined) parts.push(`activity=${patch.activity ?? "(cleared)"}`);
        if (patch.location !== undefined) parts.push(`location=${patch.location ?? "(cleared)"}`);
        const title = `State change: ${parts.join(", ")}`.slice(0, 120);
        const today = new Date().toISOString().slice(0, 10);
        await api.addEvent(avatarName, { date: today, title });
      }
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2000);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <header>
        <h2 className="text-lg font-semibold">Current state</h2>
      </header>
      <div className="p-4 border rounded bg-gray-50 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="block">
            <span className="block text-sm font-medium">Mood</span>
            <input
              type="text"
              maxLength={MAX_LEN}
              className="mt-1 w-full border rounded px-3 py-2 text-sm"
              value={mood}
              onChange={(e) => setMood(e.target.value)}
              placeholder="e.g. anxious"
            />
          </label>
          <label className="block">
            <span className="block text-sm font-medium">Activity</span>
            <input
              type="text"
              maxLength={MAX_LEN}
              className="mt-1 w-full border rounded px-3 py-2 text-sm"
              value={activity}
              onChange={(e) => setActivity(e.target.value)}
              placeholder="e.g. reading"
            />
          </label>
          <label className="block">
            <span className="block text-sm font-medium">Location</span>
            <input
              type="text"
              maxLength={MAX_LEN}
              className="mt-1 w-full border rounded px-3 py-2 text-sm"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. café on Mission"
            />
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={appendEvent} onChange={(e) => setAppendEvent(e.target.checked)} />
          <span>Also append a state-change event to the timeline</span>
        </label>
        {saveError !== null && (
          <div className="p-2 border border-red-300 rounded bg-red-50 text-xs text-red-700">{saveError}</div>
        )}
        <div className="flex items-center gap-3">
          <button
            className="px-3 py-1 bg-blue-600 text-white rounded text-sm disabled:bg-gray-300"
            onClick={() => void onSave()}
            disabled={!dirty || saving}
          >
            {saving ? "Saving…" : "Save"}
          </button>
          {savedFlash && <span className="text-green-600 text-sm">Saved ✓</span>}
        </div>
      </div>
      <p className="text-xs text-gray-500">Last updated: {formatTimestamp(state.last_updated)}</p>
    </div>
  );
}
