"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Pencil, Search, ShieldCheck, Users as UsersIcon } from "lucide-react";
import { api, ApiError, dateTime } from "@/lib/api";
import { ALL_ROLES, ROLE_HELP } from "@/lib/admin";
import { useAuth, type Role } from "@/lib/auth";
import { useFetch } from "@/lib/useFetch";
import { Alert, Field, PageHead, Spinner } from "@/components/ui";
import Modal from "@/components/Modal";

type Person = { id: string; name: string; email: string; roles: Role[]; phoneNumber: string | null; isActive: boolean; emailVerified: boolean; authProviders: string[]; createdAt: string };
type ListData = { users: Person[]; pagination: { page: number; pages: number; total: number } };

function EditPerson({ person, self, onClose, onSaved }: { person: Person; self: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(person.name);
  const [phone, setPhone] = useState(person.phoneNumber ?? "");
  const [roles, setRoles] = useState<Role[]>(person.roles);
  const [active, setActive] = useState(person.isActive);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const toggle = (r: Role) => setRoles((all) => (all.includes(r) ? all.filter((x) => x !== r) : [...all, r]));
  const changed = name.trim() !== person.name || (phone.trim() || null) !== person.phoneNumber || active !== person.isActive || roles.slice().sort().join() !== person.roles.slice().sort().join();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body: Record<string, unknown> = { name: name.trim(), phoneNumber: phone.trim() || null };
      if (!self) {
        body.roles = roles;
        body.isActive = active;
      }
      await api.patch(`/users/${person.id}`, body);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save.");
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirm(`Permanently delete ${person.name}? This cannot be undone. (Deactivating is the safer choice.)`)) return;
    setBusy(true);
    setError("");
    try {
      await api.del(`/users/${person.id}`);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete.");
      setBusy(false);
    }
  }

  return (
    <Modal title={person.name} onClose={onClose}>
      <form onSubmit={save} noValidate>
        <p className="hint" style={{ marginBottom: "1rem" }}>{person.email} · joined {dateTime(person.createdAt)}{person.authProviders.includes("google") ? " · Google sign-in" : ""}</p>
        {error ? <Alert>{error}</Alert> : null}
        {self ? <Alert kind="info">This is you. You can change your name and phone, but not your own roles or access.</Alert> : null}
        <Field label="Full name" value={name} onChange={(e) => setName(e.target.value)} />
        <Field label="Phone (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+201001234567" />
        <div className="field">
          <span>Roles</span>
          <div className="options">
            {ALL_ROLES.map((r) => (
              <label key={r} className="check">
                <input type="checkbox" checked={roles.includes(r)} disabled={self} onChange={() => toggle(r)} />
                <span><b>{r}</b><small>{ROLE_HELP[r]}</small></span>
              </label>
            ))}
          </div>
          {roles.length === 0 ? <small style={{ color: "var(--danger)" }}>A person needs at least one role.</small> : null}
        </div>
        <label className="check" style={{ marginBottom: "1.4rem" }}>
          <input type="checkbox" checked={active} disabled={self} onChange={(e) => setActive(e.target.checked)} />
          <span><b>Account is active</b><small>Switching this off signs the person out everywhere and blocks sign-in. Their records stay.</small></span>
        </label>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <button className="btn btn-primary" disabled={busy || !changed || !name.trim() || roles.length === 0}>{busy ? "Saving…" : "Save changes"}</button>
          {!self ? <button type="button" className="btn btn-danger btn-sm" onClick={remove} disabled={busy}>Delete account</button> : null}
        </div>
      </form>
    </Modal>
  );
}

export default function UsersPage() {
  const { user: me } = useAuth();
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [active, setActive] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Person | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  const params = new URLSearchParams({ page: String(page), limit: "15" });
  if (search) params.set("search", search);
  if (role) params.set("role", role);
  if (active) params.set("isActive", active);
  const { data, error, loading, reload } = useFetch<ListData>(`/users?${params}`);

  return (
    <div className="stack">
      <PageHead eyebrow="Admin" title="People">
        Everyone with an account. Give roles, turn access off, or correct a name.
      </PageHead>

      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="row">
          <select className="input" style={{ width: "auto" }} value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }} aria-label="Filter by role">
            <option value="">All roles</option>
            {ALL_ROLES.map((r) => <option key={r}>{r}</option>)}
          </select>
          <select className="input" style={{ width: "auto" }} value={active} onChange={(e) => { setActive(e.target.value); setPage(1); }} aria-label="Filter by access">
            <option value="">Active and inactive</option>
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </select>
        </div>
        <label className="search">
          <Search size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or email" aria-label="Search people" />
        </label>
      </div>

      {error ? <Alert>Could not load the people list.</Alert> : null}
      {loading ? (
        <div className="center"><Spinner /></div>
      ) : !data || data.users.length === 0 ? (
        <div className="empty">
          <span className="ic"><UsersIcon size={28} /></span>
          <h3>No one matches</h3>
          <p>Try another search or filter.</p>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Person</th><th>Roles</th><th>Access</th><th>Joined</th><th /></tr></thead>
              <tbody>
                {data.users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      {u.roles.includes("Student") ? <Link href={`/app/academy/students/${u.id}`} style={{ textDecoration: "underline" }}><b>{u.name}</b></Link> : <b>{u.name}</b>}{u.id === me?.id ? <span className="badge" style={{ marginLeft: 8 }}>You</span> : null}
                      <small>{u.email}{u.emailVerified ? "" : " · not confirmed"}</small>
                    </td>
                    <td><div className="role-chips">{u.roles.map((r) => <span key={r} className={`badge ${r === "SuperAdmin" ? "" : "badge-purple"}`}>{r === "SuperAdmin" ? <ShieldCheck size={11} style={{ marginRight: 4 }} /> : null}{r}</span>)}</div></td>
                    <td>{u.isActive ? <span style={{ color: "var(--success)" }}>Active</span> : <span style={{ color: "var(--danger)" }}>Inactive</span>}</td>
                    <td>{dateTime(u.createdAt)}</td>
                    <td><button type="button" className="btn btn-sm" onClick={() => setEditing(u)}><Pencil size={13} /> Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.pagination.pages > 1 ? (
            <div className="pager">
              <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={14} /> Previous</button>
              <span className="muted">Page {data.pagination.page} of {data.pagination.pages} · {data.pagination.total} people</span>
              <button type="button" className="btn btn-sm" disabled={page >= data.pagination.pages} onClick={() => setPage(page + 1)}>Next <ChevronRight size={14} /></button>
            </div>
          ) : (
            <p className="hint">{data.pagination.total} {data.pagination.total === 1 ? "person" : "people"}</p>
          )}
        </>
      )}

      {editing ? (
        <EditPerson
          key={editing.id}
          person={editing}
          self={editing.id === me?.id}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      ) : null}
    </div>
  );
}
