// apps/web/src/components/timeline-section.tsx
// Self-contained CRUD list for an avatar's life events. Fetches on mount and
// refetches after every mutation so the list always reflects backend truth.

import { useEffect, useState, type ReactElement } from "react";
import type { Event } from "@personae/types";
import { api } from "../lib/api.js";

interface TimelineSectionProps {
  avatarName: string;
}

interface EventFormValues {
  date: string;
  title: string;
  description: string;
  location: string;
  mood_at_time: string;
  include_in_persona_md: boolean;
}

const EMPTY_FORM: EventFormValues = {
  date: "",
  title: "",
  description: "",
  location: "",
  mood_at_time: "",
  include_in_persona_md: false,
};

function toFormValues(event: Event): EventFormValues {
  return {
    date: event.date,
    title: event.title,
    description: event.description,
    location: event.location ?? "",
    mood_at_time: event.mood_at_time ?? "",
    include_in_persona_md: event.include_in_persona_md,
  };
}

interface EventFormProps {
  initial?: EventFormValues;
  submitting: boolean;
  error: string | null;
  onSave: (values: EventFormValues) => void;
  onCancel: () => void;
}

function EventForm({ initial, submitting, error, onSave, onCancel }: EventFormProps): ReactElement {
  const [values, setValues] = useState<EventFormValues>(initial ?? EMPTY_FORM);
  const titleOk = values.title.length >= 1 && values.title.length <= 120;
  const dateOk = values.date.trim().length > 0;
  const descriptionOk = values.description.length <= 2000;
  const canSave = titleOk && dateOk && descriptionOk && !submitting;

  return (
    <div className="p-4 border rounded bg-gray-50 space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="block">
          <span className="block text-sm font-medium">Date</span>
          <input
            type="date"
            className="mt-1 w-full border rounded px-3 py-2 text-sm"
            value={values.date}
            onChange={(e) => setValues({ ...values, date: e.target.value })}
          />
        </label>
        <label className="block">
          <span className="block text-sm font-medium">Title (1-120)</span>
          <input
            type="text"
            maxLength={120}
            className="mt-1 w-full border rounded px-3 py-2 text-sm"
            value={values.title}
            onChange={(e) => setValues({ ...values, title: e.target.value })}
          />
        </label>
      </div>
      <label className="block">
        <span className="block text-sm font-medium">Description (0-2000)</span>
        <textarea
          rows={3}
          maxLength={2000}
          className="mt-1 w-full border rounded px-3 py-2 text-sm"
          value={values.description}
          onChange={(e) => setValues({ ...values, description: e.target.value })}
        />
      </label>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="block">
          <span className="block text-sm font-medium">Location (optional)</span>
          <input
            type="text"
            className="mt-1 w-full border rounded px-3 py-2 text-sm"
            value={values.location}
            onChange={(e) => setValues({ ...values, location: e.target.value })}
          />
        </label>
        <label className="block">
          <span className="block text-sm font-medium">Mood at time (optional)</span>
          <input
            type="text"
            className="mt-1 w-full border rounded px-3 py-2 text-sm"
            value={values.mood_at_time}
            onChange={(e) => setValues({ ...values, mood_at_time: e.target.value })}
          />
        </label>
      </div>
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

interface EventRowProps {
  event: Event;
  onEdit: () => void;
  onDelete: () => void;
}

function EventRow({ event, onEdit, onDelete }: EventRowProps): ReactElement {
  const [expanded, setExpanded] = useState(false);
  const description = event.description;
  const hasMore = description.length > 160;
  const shown = expanded || !hasMore ? description : `${description.slice(0, 160)}…`;
  return (
    <li className="py-3">
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="text-sm font-mono text-gray-500">{event.date}</span>
        <span className="font-medium">{event.title}</span>
        {event.location !== undefined && event.location.length > 0 && (
          <span className="text-xs text-gray-500">· {event.location}</span>
        )}
        {event.include_in_persona_md && (
          <span className="text-xs px-2 py-0.5 bg-blue-50 text-blue-700 rounded">in persona.md</span>
        )}
      </div>
      {description.length > 0 && (
        <p className="mt-1 text-sm text-gray-700 whitespace-pre-wrap">
          {shown}
          {hasMore && (
            <button
              className="ml-2 text-xs text-blue-600 hover:underline"
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? "show less" : "show more"}
            </button>
          )}
        </p>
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

export function TimelineSection({ avatarName }: TimelineSectionProps): ReactElement {
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const refetch = async (): Promise<void> => {
    setLoading(true);
    setListError(null);
    try {
      const list = await api.listEvents(avatarName);
      setEvents(list);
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

  const onAdd = async (values: EventFormValues): Promise<void> => {
    setSubmitting(true);
    setFormError(null);
    try {
      const input: Parameters<typeof api.addEvent>[1] = {
        date: values.date,
        title: values.title,
        include_in_persona_md: values.include_in_persona_md,
      };
      if (values.description.length > 0) input.description = values.description;
      if (values.location.length > 0) input.location = values.location;
      if (values.mood_at_time.length > 0) input.mood_at_time = values.mood_at_time;
      await api.addEvent(avatarName, input);
      setShowAdd(false);
      await refetch();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const onUpdate = async (id: string, values: EventFormValues): Promise<void> => {
    setSubmitting(true);
    setFormError(null);
    try {
      await api.updateEvent(avatarName, id, {
        date: values.date,
        title: values.title,
        description: values.description,
        location: values.location,
        mood_at_time: values.mood_at_time,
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
    if (!confirm("Delete this event?")) return;
    try {
      await api.deleteEvent(avatarName, id);
      await refetch();
    } catch (e) {
      setListError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="space-y-4">
      <header className="flex justify-between items-center">
        <h2 className="text-lg font-semibold">Timeline</h2>
        <button
          onClick={() => {
            setShowAdd(true);
            setEditingId(null);
            setFormError(null);
          }}
          className="px-3 py-1 bg-blue-600 text-white rounded text-sm"
          disabled={showAdd}
        >
          + Add event
        </button>
      </header>
      {showAdd && (
        <EventForm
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
      {events.length === 0 && !loading && <p className="text-gray-500 italic text-sm">No events yet.</p>}
      {events.length > 0 && (
        <ul className="divide-y border-t border-b">
          {events.map((event) =>
            editingId === event.id ? (
              <li key={event.id} className="py-3">
                <EventForm
                  initial={toFormValues(event)}
                  submitting={submitting}
                  error={formError}
                  onSave={(v) => void onUpdate(event.id, v)}
                  onCancel={() => {
                    setEditingId(null);
                    setFormError(null);
                  }}
                />
              </li>
            ) : (
              <EventRow
                key={event.id}
                event={event}
                onEdit={() => {
                  setEditingId(event.id);
                  setShowAdd(false);
                  setFormError(null);
                }}
                onDelete={() => void onDelete(event.id)}
              />
            ),
          )}
        </ul>
      )}
    </div>
  );
}
