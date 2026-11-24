"use client";

import { useFetch } from "@/lib/useFetch";

type U = { id: string; name: string; email: string };

// Tick the instructors who teach a course or module. Only active people with the Instructor role are offered.
export default function InstructorPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const { data, loading } = useFetch<{ users: U[] }>("/users?role=Instructor&isActive=true&limit=100&sort=userName");
  const list = data?.users ?? [];
  return (
    <fieldset className="field" style={{ border: 0, padding: 0 }}>
      <span>Instructors</span>
      {loading ? <small className="hint">Loading…</small> : list.length === 0 ? <small className="hint">No instructors yet. Give someone the Instructor role in Users first.</small> : (
        <div className="stack" style={{ gap: "0.5rem" }}>
          {list.map((u) => (
            <label key={u.id} className="check">
              <input type="checkbox" checked={value.includes(u.id)} onChange={(e) => onChange(e.target.checked ? [...value, u.id] : value.filter((x) => x !== u.id))} />
              <span>{u.name} <small className="hint">{u.email}</small></span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}
