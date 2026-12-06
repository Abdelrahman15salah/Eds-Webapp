"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, ExternalLink, Maximize2, ShieldAlert } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { Material } from "@/lib/academy";
import { Alert, Spinner } from "../ui";
import Modal from "../Modal";

type Access =
  | { type: "file"; url: string; fileName: string; watermark?: { text: string } }
  | { type: "image"; url: string; watermark?: { text: string } }
  | { type: "pages"; pageCount: number; watermark?: { text: string } }
  | { type: "video"; embedUrl: string; downloadUrl?: string; watermark?: { text: string } };
type Page = { n: number; url: string };

// Images and PDF pages arrive already stamped by the server. Video cannot be stamped, so it gets a very faint tile over the player.
const tile = (text: string) => {
  const safe = text.replace(/[<>&"']/g, "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200"><text x="20" y="120" font-family="Arial" font-size="17" font-weight="700" fill="#808080" fill-opacity="0.12" transform="rotate(-24 180 100)">${safe}</text></svg>`;
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
};

function Marked({ text, children }: { text?: string; children: React.ReactNode }) {
  const style = useMemo(() => (text ? { backgroundImage: tile(text) } : undefined), [text]);
  const box = useRef<HTMLDivElement>(null);
  return (
    <div className="marked" ref={box}>
      <button type="button" className="btn btn-icon btn-ghost fs-btn" aria-label="Full screen" onClick={() => box.current?.requestFullscreen?.()}><Maximize2 size={15} /></button>
      {children}
      {text ? <div className="wm" style={style} aria-hidden="true" /> : null}
    </div>
  );
}

// Opens one study material. PDFs are shown page by page as pictures, so the file itself is never handed to the student
// unless the instructor allowed downloads. Screenshots cannot be prevented, which is why the watermark exists.
export default function MaterialViewer({ material, onClose }: { material: Material; onClose: () => void }) {
  const [access, setAccess] = useState<Access | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [total, setTotal] = useState(0);
  const [more, setMore] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    api
      .get<Access>(`/materials/${material.id}/access`)
      .then(async (a) => {
        if (!alive) return;
        setAccess(a);
        if (a.type === "pages") {
          const d = await api.get<{ pages: Page[]; pageCount: number }>(`/materials/${material.id}/pages?from=1`);
          if (!alive) return;
          setPages(d.pages);
          setTotal(d.pageCount);
        }
      })
      .catch((e) => alive && setError({ code: e instanceof ApiError ? e.code : "ERROR", message: e instanceof ApiError ? e.message : "Could not open this material." }));
    return () => {
      alive = false;
    };
  }, [material.id, attempt]);

  async function loadMore() {
    setMore(true);
    try {
      const d = await api.get<{ pages: Page[] }>(`/materials/${material.id}/pages?from=${pages.length + 1}`);
      setPages((p) => [...p, ...d.pages]);
    } catch (e) {
      setError({ code: "ERROR", message: e instanceof ApiError ? e.message : "Could not load more pages." });
    } finally {
      setMore(false);
    }
  }

  async function openInline() {
    const d = await api.get<{ url: string }>(`/materials/${material.id}/access?inline=true`);
    window.open(d.url, "_blank", "noopener");
  }

  const wm = access?.watermark?.text;
  const waiting = error && ["VIEW_PROCESSING", "VIDEO_PROCESSING", "UPLOAD_NOT_READY"].includes(error.code);

  return (
    <Modal title={material.title} onClose={onClose} wide>
      <div className="protected" onContextMenu={(e) => e.preventDefault()}>
        {error ? (
          <div className="stack">
            <Alert kind={waiting ? "info" : "error"}>{error.message}</Alert>
            {waiting ? <button type="button" className="btn" onClick={() => { setError(null); setAccess(null); setAttempt((n) => n + 1); }}>Try again</button> : null}
          </div>
        ) : !access ? (
          <div className="center"><Spinner /></div>
        ) : access.type === "file" ? (
          <div className="stack" style={{ maxWidth: 520 }}>
            <p className="muted">Your instructor allowed you to download this file.</p>
            <div className="row">
              {material.kind !== "document" || material.file?.mimeType === "application/pdf" ? (
                <button type="button" className="btn" onClick={openInline}><ExternalLink size={15} /> Open</button>
              ) : null}
              <a className="btn btn-primary" href={access.url} download={access.fileName}><Download size={15} /> Download {access.fileName}</a>
            </div>
          </div>
        ) : access.type === "image" ? (
          <div className="marked"><img src={access.url} alt={material.title} draggable={false} className="material-img" /></div>
        ) : access.type === "video" ? (
          <>
            <Marked text={wm}>
              <div className="video-box">
                <iframe src={access.embedUrl} title={material.title} allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture" />
              </div>
            </Marked>
            {access.downloadUrl ? (
              <div className="row" style={{ marginTop: "0.8rem" }}>
                <a className="btn" href={access.downloadUrl} download><Download size={15} /> Download video</a>
              </div>
            ) : null}
          </>
        ) : (
          <div className="stack" style={{ gap: "1rem" }}>
            <p className="hint"><ShieldAlert size={13} style={{ display: "inline", verticalAlign: "-2px" }} /> This document is view-only. {total} page{total === 1 ? "" : "s"}.</p>
            {pages.map((p) => (
              <div className="marked" key={p.n}>
                <img src={p.url} alt={`Page ${p.n} of ${total}`} draggable={false} className="material-img" loading="lazy" />
                <span className="page-n">{p.n} / {total}</span>
              </div>
            ))}
            {pages.length < total ? (
              <button type="button" className="btn" disabled={more} onClick={loadMore}>{more ? "Loading…" : `Load more pages (${total - pages.length} left)`}</button>
            ) : null}
          </div>
        )}
      </div>
    </Modal>
  );
}
