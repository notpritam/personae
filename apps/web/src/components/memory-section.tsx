// apps/web/src/components/memory-section.tsx
// Self-contained CRUD list for an avatar's character-memory entries.
// Groups entries by category in canonical order; each non-empty category is
// a collapsible section. Empty categories stay hidden — operators add new
// entries via the single "Add memory entry" form which carries a category select.

import { useEffect, useMemo, useState, type ReactElement } from "react";
import type { MemoryCategory, MemoryEntry } from "@personae/types";
import { api } from "../lib/api.js";

const CATEGORY_ORDER: ReadonlyArray<MemoryCategory> = [
  "personality",
  "preferences",
  "relationships",
  "backstory_beats",
  "skills",
  "fears",
  "goals",
  "other",
];

const CATEGORY_DISPLAY: Record<MemoryCategory, string> = {
  personality: "Personality",
  preferences: "Preferences",
  relationships: "Relationships",
  backstory_beats: "Backstory beats",
  skills: "Skills",
  fears: "Fears",
  goals: "Goals",
  other: "Other",
};

interface MemorySectionProps {
  avatarName: string;
}

interface MemoryFormValues {
  category: MemoryCategory;
  key: string;
  value: string;
  context: string;
  include_in_persona_md: boolean;
}

const EMPTY_FORM: MemoryFormValues = {
  category: "personality",
  key: "",
  value: "",
  context: "",
  include_in_persona_md: false,
};

function toFormValues(entry: MemoryEntry): MemoryFormValues {
  return {
    category: entry.category,
    key: entry.key,
    value: entry.value,
    context: entry.context ?? "",
    include_in_persona_md: entry.include_in_persona_md,
  };
}

interface MemoryFormProps {
  initial?: MemoryFormValues;
  submitting: boolean;
  error: string | null;
  onSave: (values: MemoryFormValues) => void;
  onCancel: () => void;
}

function MemoryForm({ initial, submitting, error, onSave, onCancel }: MemoryFormProps): ReactElement {
  const [values, setValues] = useState<MemoryFormValues>(initial ?? EMPTY_FORM);
  const keyOk = values.key.length >= 1 && values.key.length <= 100;
  const valueOk = values.value.length >= 1 && values.value.length <= 1000;
  const contextOk = values.context.length <= 500;
  const canSave = keyOk && valueOk && contextOk && !submitting;

  return (
    <div className="p-4 border rounded bg-gray-50 space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="block">
          <span className="block text-sm font-medium">Category</span>
          <select
            className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white"
            value={values.category}
            onChange={(e) => setValues({ ...values, category: e.target.value as MemoryCategory })}
          >
            {CATEGORY_ORDER.map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_DISPLAY[cat]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="block text-sm font-medium">Key (1-100)</span>
          <input
            type="text"
            maxLength={100}
            className="mt-1 w-full border rounded px-3 py-2 text-sm"
            value={values.key}
            onChange={(e) => setValues({ ...values, key: e.target.value })}
          />
        </label>
      </div>
      <label className="block">
        <span className="block text-sm font-medium">Value (1-1000)</span>
        <textarea
          rows={3}
          maxLength={1000}
          className="mt-1 w-full border rounded px-3 py-2 text-sm"
          value={values.value}
          onChange={(e) => setValues({ ...values, value: e.target.value })}
        />
      </label>
      <label className="block">
        <span className="block text-sm font-medium">Context (optional, 0-500)</span>
        <textarea
          rows={2}
          maxLength={500}
          className="mt-1 w-full border rounded px-3 py-2 text-sm"
          value={values.context}
          onChange={(e) => setValues({ ...values, context: e.target.value })}
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={values.include_in_persona_md}
          onChange={(e) => setValues({ ...values, include_in_persona_md: e.target.checked })}
        />
        <span>Include in persona.md AUTO block</span>
      </label>
      {error !== null && (
        <div className="p-2 border border-red-300 rounded bg-red-50 text-xs text-red-700">{error}</div>
      )}
      <div className="flex gap-2">
        <button
          className="px-3 py-1 bg-blue-600 text-white rounded text-sm disabled:bg-gray-300"
          onClick={() => onSave(values)}
          disabled={!canSave}
        >
          {submitting ? "Saving…" : "Save"}
        </button>
        <button className="px-3 py-1 border rounded text-sm" onClick={onCancel} disabled={submitting}>
          Cancel
        </button>
      </div>
    </div>
  );
}

interface MemoryRowProps {
  entry: MemoryEntry;
  onEdit: () => void;
  onDelete: () => void;
}

function MemoryRow({ entry, onEdit, onDelete }: MemoryRowProps): ReactElement {
  return (
    <li className="py-2">
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="font-medium">{entry.key}</span>
        <span className="text-sm text-gray-700">{entry.value}</span>
        {entry.include_in_persona_md && (
          <span className="text-xs px-2 py-0.5 bg-blue-50 text-blue-700 rounded">in persona.md</span>
        )}
      </div>
      {entry.context !== undefined && entry.context.length > 0 && (
        <p className="mt-0.5 text-xs text-gray-500 italic">{entry.context}</p>
      )}
      <div className="mt-1 flex gap-3 text-xs">
        <button className="text-blue-600 hover:underline" onClick={onEdit}>
          Edit
        </button>
        <button className="text-red-600 hover:underline" onClick={onDelete}>
          Delete
        </button>
      </div>
    </li>
  );
}

export function MemorySection({ avatarName }: MemorySectionProps): ReactElement {
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<MemoryCategory>>(new Set());

  const refetch = async (): Promise<void> => {
    setLoading(true);
    setListError(null);
    try {
      const list = await api.listMemory(avatarName);
      setEntries(list);
    } catch (e) {
      setListError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avatarName]);

  const grouped = useMemo(() => {
    const map = new Map<MemoryCategory, MemoryEntry[]>();
    for (const entry of entries) {
      const bucket = map.get(entry.category) ?? [];
      bucket.push(entry);
      map.set(entry.category, bucket);
    }
    return map;
  }, [entries]);

  const toggleCategory = (cat: MemoryCategory): void => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const onAdd = async (values: MemoryFormValues): Promise<void> => {
    setSubmitting(true);
    setFormError(null);
    try {
      const input: Parameters<typeof api.addMemoryEntry>[1] = {
        category: values.category,
        key: values.key,
        value: values.value,
        include_in_persona_md: values.include_in_persona_md,
      };
      if (values.context.length > 0) input.context = values.context;
      await api.addMemoryEntry(avatarName, input);
      setShowAdd(false);
      await refetch();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const onUpdate = async (id: string, values: MemoryFormValues): Promise<void> => {
    setSubmitting(true);
    setFormError(null);
    try {
      await api.updateMemoryEntry(avatarName, id, {
        category: values.category,
        key: values.key,
        value: values.value,
        context: values.context,
        include_in_persona_md: values.include_in_persona_md,
      });
      setEditingId(null);
      await refetch();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const onDelete = async (id: string): Promise<void> => {
    if (!confirm("Delete this memory entry?")) return;
    try {
      await api.deleteMemoryEntry(avatarName, id);
      await refetch();
    } catch (e) {
      setListError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="space-y-4">
      <header className="flex justify-between items-center">
        <h2 className="text-lg font-semibold">Memory</h2>
        <button
          onClick={() => {
            setShowAdd(true);
            setEditingId(null);
            setFormError(null);
          }}
          className="px-3 py-1 bg-blue-600 text-white rounded text-sm"
          disabled={showAdd}
        >
          + Add memory entry
        </button>
      </header>
      {showAdd && (
        <MemoryForm
          submitting={submitting}
          error={formError}
          onSave={(v) => void onAdd(v)}
          onCancel={() => {
            setShowAdd(false);
            setFormError(null);
          }}
        />
      )}
      {listError !== null && (
        <div className="p-2 border border-red-300 rounded bg-red-50 text-xs text-red-700">{listError}</div>
      )}
      {loading && <p className="text-gray-500 text-sm">loading…</p>}
      {entries.length === 0 && !loading && (
        <p className="text-gray-500 italic text-sm">No memory entries yet.</p>
      )}
      {CATEGORY_ORDER.map((cat) => {
        const bucket = grouped.get(cat);
        if (bucket === undefined || bucket.length === 0) return null;
        const isCollapsed = collapsed.has(cat);
        return (
          <section key={cat} className="border rounded">
            <button
              className="w-full px-3 py-2 flex justify-between items-center text-sm font-medium bg-gray-50 hover:bg-gray-100"
              onClick={() => toggleCategory(cat)}
            >
              <span>
                {CATEGORY_DISPLAY[cat]} <span className="text-gray-500 font-normal">({bucket.length})</span>
              </span>
              <span className="text-gray-500 text-xs">{isCollapsed ? "▸" : "▾"}</span>
            </button>
            {!isCollapsed && (
              <ul className="divide-y px-3">
                {bucket.map((entry) =>
                  editingId === entry.id ? (
                    <li key={entry.id} className="py-3">
                      <MemoryForm
                        initial={toFormValues(entry)}
                        submitting={submitting}
                        error={formError}
                        onSave={(v) => void onUpdate(entry.id, v)}
                        onCancel={() => {
                          setEditingId(null);
                          setFormError(null);
                        }}
                      />
                    </li>
                  ) : (
                    <MemoryRow
                      key={entry.id}
                      entry={entry}
                      onEdit={() => {
                        setEditingId(entry.id);
                        setShowAdd(false);
                        setFormError(null);
                      }}
                      onDelete={() => void onDelete(entry.id)}
                    />
                  ),
                )}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
