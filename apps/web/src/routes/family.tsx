// apps/web/src/routes/family.tsx
// Family page — a category-pinned view of MemoryEntry rows where
// category === "relationships". Renders a grid of cards (key = person name,
// value = description, context = extra notes) and supports inline add / edit /
// delete via the existing memory API. Part of the Phase 7.5 Life IA reorg.

import { useEffect, useMemo, useState, type ReactElement } from "react";
import type { MemoryEntry } from "@personae/types";
import { useAppShell } from "../components/app-shell.js";
import { api } from "../lib/api.js";

interface FamilyFormValues {
  key: string;
  value: string;
  context: string;
  include_in_persona_md: boolean;
}

const EMPTY_FORM: FamilyFormValues = {
  key: "",
  value: "",
  context: "",
  include_in_persona_md: false,
};

function toFormValues(entry: MemoryEntry): FamilyFormValues {
  return {
    key: entry.key,
    value: entry.value,
    context: entry.context ?? "",
    include_in_persona_md: entry.include_in_persona_md,
  };
}

interface FamilyFormProps {
  initial?: FamilyFormValues;
  submitting: boolean;
  error: string | null;
  onSave: (values: FamilyFormValues) => void;
  onCancel: () => void;
}

function FamilyForm({ initial, submitting, error, onSave, onCancel }: FamilyFormProps): ReactElement {
  const [values, setValues] = useState<FamilyFormValues>(initial ?? EMPTY_FORM);
  const keyOk = values.key.length >= 1 && values.key.length <= 100;
  const valueOk = values.value.length >= 1 && values.value.length <= 1000;
  const contextOk = values.context.length <= 500;
  const canSave = keyOk && valueOk && contextOk && !submitting;

  return (
    <div className="p-4 border rounded bg-gray-50 space-y-3">
      <label className="block">
        <span className="block text-sm font-medium">Name (1-100)</span>
        <input
          type="text"
          maxLength={100}
          placeholder="e.g. Kenji"
          className="mt-1 w-full border rounded px-3 py-2 text-sm"
          value={values.key}
          onChange={(e) => setValues({ ...values, key: e.target.value })}
        />
      </label>
      <label className="block">
        <span className="block text-sm font-medium">Relationship (1-1000)</span>
        <textarea
          rows={2}
          maxLength={1000}
          placeholder="e.g. older brother, lives in Osaka"
          className="mt-1 w-full border rounded px-3 py-2 text-sm"
          value={values.value}
          onChange={(e) => setValues({ ...values, value: e.target.value })}
        />
      </label>
      <label className="block">
        <span className="block text-sm font-medium">Notes (optional, 0-500)</span>
        <textarea
          rows={2}
          maxLength={500}
          placeholder="extra context, history, dynamic…"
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

interface FamilyCardProps {
  entry: MemoryEntry;
  onEdit: () => void;
  onDelete: () => void;
}

function FamilyCard({ entry, onEdit, onDelete }: FamilyCardProps): ReactElement {
  return (
    <article className="p-4 border rounded bg-white shadow-sm flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-semibold text-gray-900">{entry.key}</h3>
        {entry.include_in_persona_md && (
          <span className="text-xs px-2 py-0.5 bg-blue-50 text-blue-700 rounded shrink-0">in persona.md</span>
        )}
      </div>
      <p className="text-sm text-gray-700">{entry.value}</p>
      {entry.context !== undefined && entry.context.length > 0 && (
        <p className="text-xs text-gray-500 italic">{entry.context}</p>
      )}
      <div className="mt-auto pt-2 flex gap-3 text-xs">
        <button className="text-blue-600 hover:underline" onClick={onEdit}>
          Edit
        </button>
        <button className="text-red-600 hover:underline" onClick={onDelete}>
          Delete
        </button>
      </div>
    </article>
  );
}

export function Family(): ReactElement {
  const { selectedAvatar } = useAppShell();
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const refetch = async (name: string): Promise<void> => {
    setLoading(true);
    setListError(null);
    try {
      const list = await api.listMemory(name);
      setEntries(list);
    } catch (e) {
      setListError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedAvatar === null) {
      setEntries([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setListError(null);
    api
      .listMemory(selectedAvatar)
      .then((list) => {
        if (cancelled) return;
        setEntries(list);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setListError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
      });
    return (): void => {
      cancelled = true;
    };
  }, [selectedAvatar]);

  const family = useMemo(() => entries.filter((entry) => entry.category === "relationships"), [entries]);

  if (selectedAvatar === null) {
    return <div className="p-8">Pick a persona first.</div>;
  }

  const onAdd = async (values: FamilyFormValues): Promise<void> => {
    setSubmitting(true);
    setFormError(null);
    try {
      const input: Parameters<typeof api.addMemoryEntry>[1] = {
        category: "relationships",
        key: values.key,
        value: values.value,
        include_in_persona_md: values.include_in_persona_md,
      };
      if (values.context.length > 0) input.context = values.context;
      await api.addMemoryEntry(selectedAvatar, input);
      setShowAdd(false);
      await refetch(selectedAvatar);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const onUpdate = async (id: string, values: FamilyFormValues): Promise<void> => {
    setSubmitting(true);
    setFormError(null);
    try {
      await api.updateMemoryEntry(selectedAvatar, id, {
        category: "relationships",
        key: values.key,
        value: values.value,
        context: values.context,
        include_in_persona_md: values.include_in_persona_md,
      });
      setEditingId(null);
      await refetch(selectedAvatar);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const onDelete = async (id: string): Promise<void> => {
    if (!confirm("Remove this family member?")) return;
    try {
      await api.deleteMemoryEntry(selectedAvatar, id);
      await refetch(selectedAvatar);
    } catch (e) {
      setListError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="p-8 max-w-5xl mx-auto">
      <header className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Family</h1>
          <p className="text-sm text-gray-600">
            People close to @{selectedAvatar} — family, partners, close friends, mentors.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setShowAdd(true);
            setEditingId(null);
            setFormError(null);
          }}
          className="px-3 py-1 bg-blue-600 text-white rounded text-sm disabled:bg-gray-300"
          disabled={showAdd}
        >
          + Add family member
        </button>
      </header>

      {showAdd && (
        <div className="mb-6">
          <FamilyForm
            submitting={submitting}
            error={formError}
            onSave={(v) => void onAdd(v)}
            onCancel={() => {
              setShowAdd(false);
              setFormError(null);
            }}
          />
        </div>
      )}

      {listError !== null && (
        <div className="mb-4 p-2 border border-red-300 rounded bg-red-50 text-xs text-red-700">
          {listError}
        </div>
      )}

      {loading && <p className="text-gray-500 text-sm">loading…</p>}

      {!loading && family.length === 0 && !showAdd && (
        <p className="text-gray-500 italic text-sm">
          No family members yet. Click "+ Add family member" to add one.
        </p>
      )}

      {family.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {family.map((entry) =>
            editingId === entry.id ? (
              <div key={entry.id} className="sm:col-span-2 lg:col-span-3">
                <FamilyForm
                  initial={toFormValues(entry)}
                  submitting={submitting}
                  error={formError}
                  onSave={(v) => void onUpdate(entry.id, v)}
                  onCancel={() => {
                    setEditingId(null);
                    setFormError(null);
                  }}
                />
              </div>
            ) : (
              <FamilyCard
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
        </div>
      )}
    </div>
  );
}
