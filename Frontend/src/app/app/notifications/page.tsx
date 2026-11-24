"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck } from "lucide-react";
import { api, dateTime } from "@/lib/api";
import { Alert, PageHead, Spinner } from "@/components/ui";

type Note = {
  id: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
  link: { labCaseId?: string | null; courseId?: string | null; moduleId?: string | null; certificateId?: string | null; orderId?: string | null };
};

// Where a notification leads, once those screens exist. Until then it only marks it as read.
const target = (n: Note) => {
  if (n.link.labCaseId) return `/app/lab/cases/${n.link.labCaseId}`;
  if (n.type.startsWith("certificate")) return "/app/academy/certificates";
  if (n.type.startsWith("assignment")) return "/app/academy/assignments";
  if (n.type.startsWith("session") || n.type.startsWith("announcement")) return "/app/academy/sessions";
  return null;
};

const changed = () => window.dispatchEvent(new Event("eds:notifications-changed"));

export default function NotificationsPage() {
  const router = useRouter();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    api
      .get<{ notifications: Note[] }>("/notifications?limit=50")
      .then((d) => alive && setNotes(d.notifications))
      .catch(() => alive && setError("Could not load your notifications."));
    return () => {
      alive = false;
    };
  }, []);

  async function open(n: Note) {
    if (!n.read) {
      setNotes((all) => all?.map((x) => (x.id === n.id ? { ...x, read: true } : x)) ?? null);
      api.post(`/notifications/${n.id}/read`).then(changed).catch(() => {});
    }
    const to = target(n);
    if (to) router.push(to);
  }

  async function readAll() {
    await api.post("/notifications/read-all");
    setNotes((all) => all?.map((x) => ({ ...x, read: true })) ?? null);
    changed();
  }

  const unread = notes?.filter((n) => !n.read).length ?? 0;

  return (
    <div className="stack">
      <PageHead eyebrow="Inbox" title="Notifications">
        Updates about your cases, payments, live sessions and certificates.
      </PageHead>
      {error ? <Alert>{error}</Alert> : null}
      {notes === null && !error ? (
        <div className="center"><Spinner /></div>
      ) : notes && notes.length === 0 ? (
        <div className="empty">
          <span className="ic"><Bell size={28} /></span>
          <h3>You are all caught up</h3>
          <p>New updates will show up here and in the bell at the top.</p>
        </div>
      ) : notes ? (
        <>
          <div className="row">
            <button className="btn btn-sm" onClick={readAll} disabled={unread === 0}>
              <CheckCheck size={15} /> Mark all as read
            </button>
            <span className="muted">{unread ? `${unread} unread` : "Everything is read"}</span>
          </div>
          <div className="list">
            {notes.map((n) => (
              <div key={n.id} className="note" data-unread={!n.read} onClick={() => open(n)} role="button" tabIndex={0} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && open(n)}>
                <span className="pip" />
                <div>
                  <b>{n.title}</b>
                  {n.body ? <p>{n.body}</p> : null}
                  <small>{dateTime(n.createdAt)}</small>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
