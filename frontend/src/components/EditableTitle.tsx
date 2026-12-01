import { useState } from "react";

// A page title the owner can rename in place. `onRename` saves the new name
// and resolves to an error message, or null on success.
export default function EditableTitle({ name, editable, label, onRename }: {
  name: string;
  editable: boolean;
  label: string; // e.g. "collection", for accessible names
  onRename: (name: string) => Promise<string | null>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function start() {
    setDraft(name);
    setError(null);
    setEditing(true);
  }

  function cancel() {
    setEditing(false);
    setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const next = draft.trim();
    if (!next) { setError("Name is required."); return; }
    if (next === name) { cancel(); return; }
    setSaving(true);
    const err = await onRename(next);
    setSaving(false);
    if (err) setError(err);
    else setEditing(false);
  }

  if (!editing) {
    return (
      <div className="editable-title">
        <h1>{name}</h1>
        {editable && (
          <button className="btn-ghost icon-btn" onClick={start} aria-label={`Rename ${label}`} title={`Rename ${label}`}>
            <PencilIcon />
          </button>
        )}
      </div>
    );
  }

  return (
    <form className="editable-title" onSubmit={handleSubmit}>
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") cancel(); }}
        aria-label={`${label[0].toUpperCase()}${label.slice(1)} name`}
        autoFocus
        disabled={saving}
      />
      <button type="submit" className="btn-sm" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
      <button type="button" className="btn-ghost" onClick={cancel} disabled={saving}>Cancel</button>
      {error && <span className="error-msg" role="alert">{error}</span>}
    </form>
  );
}

function PencilIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17 3a2.83 2.83 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
      <path d="m15 5 4 4" />
    </svg>
  );
}
