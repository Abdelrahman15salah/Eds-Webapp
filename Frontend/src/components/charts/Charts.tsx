"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { Table2, LineChart as LineIcon } from "lucide-react";

// Series colors, checked against the dark card surface (#130d19): all inside the dark lightness band, readable
// apart for colorblind viewers (gold-bronze vs violet), and never the only way to tell series apart (legend + tooltip).
export const COLORS = { gold: "var(--chart-gold)", violet: "var(--chart-violet)" }; // the theme picks the shade
const SURFACE = "var(--surface)";

export type Series = { key: string; label: string; color: string };
export type Day = { day: string; [key: string]: number | string };

const compact = (n: number) => (Math.abs(n) >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : Math.abs(n) >= 10_000 ? `${+(n / 1000).toFixed(1)}K` : n.toLocaleString("en-US"));

// A round maximum for the y axis, so the grid lands on clean numbers.
const niceMax = (max: number) => {
  if (max <= 0) return 4;
  const pow = 10 ** Math.floor(Math.log10(max / 4));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s * 4 >= max) ?? max / 4;
  return step * 4;
};

const shortDay = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
const longDay = (d: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

// Title, optional legend, and a switch to see the same numbers as a table.
export function ChartCard({ title, subtitle, legend, table, children, right }: { title: string; subtitle?: string; legend?: Series[]; table?: { columns: string[]; rows: (string | number)[][] }; children: React.ReactNode; right?: React.ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="card chart-card">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h3>{title}</h3>
          {subtitle ? <p className="hint" style={{ marginTop: "0.2rem" }}>{subtitle}</p> : null}
        </div>
        <div className="row" style={{ gap: "0.5rem" }}>
          {right}
          {table ? (
            <button type="button" className="icon-btn" style={{ width: 34, height: 34 }} onClick={() => setAsTable((v) => !v)} aria-pressed={asTable} aria-label={asTable ? "Show the chart" : "Show as a table"} title={asTable ? "Show the chart" : "Show as a table"}>
              {asTable ? <LineIcon size={15} /> : <Table2 size={15} />}
            </button>
          ) : null}
        </div>
      </div>
      {legend && legend.length > 1 ? (
        <ul className="legend" aria-label="Legend">
          {legend.map((s) => (
            <li key={s.key}><i style={{ background: s.color }} />{s.label}</li>
          ))}
        </ul>
      ) : null}
      {asTable && table ? (
        <div className="table-wrap" style={{ marginTop: "1rem", maxHeight: 300, overflowY: "auto" }}>
          <table className="table">
            <thead><tr>{table.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div style={{ marginTop: "0.8rem" }}>{children}</div>
      )}
    </section>
  );
}


// Lines or columns over days. One y scale only: two things measured differently get two charts.
export function TimeChart({ days, series, kind, format = (n: number) => compact(n), height = 240, unitLabel }: { days: Day[]; series: Series[]; kind: "line" | "column"; format?: (n: number) => string; height?: number; unitLabel?: string }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(760); // the real pixel width, so text is never stretched
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(300, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const L = 46, R = 14, T = 12, B = 28;
  const pw = W - L - R, ph = height - T - B;
  const n = days.length;
  const values = days.flatMap((d) => series.map((s) => Number(d[s.key]) || 0));
  const max = niceMax(Math.max(0, ...values));
  const y = (v: number) => T + ph - (v / max) * ph;
  const x = (i: number) => (kind === "line" ? L + (n <= 1 ? pw / 2 : (i * pw) / (n - 1)) : L + ((i + 0.5) * pw) / n);
  const ticks = [0, 1, 2, 3, 4].map((t) => (max / 4) * t);
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 90))));
  const empty = values.every((v) => v === 0);
  const slot = pw / Math.max(n, 1);
  const barW = Math.min(24, Math.max(2, slot - 2));

  const move = (e: React.MouseEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * pw;
    const i = kind === "line" ? Math.round((px / pw) * (n - 1)) : Math.floor(px / slot);
    setHover(Math.min(n - 1, Math.max(0, i)));
  };

  const tip = hover === null ? null : days[hover];
  return (
    <div className="tchart" style={{ height }} ref={box}>
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={`${series.map((s) => s.label).join(" and ")} per day`} onMouseLeave={() => setHover(null)}>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="ch-grid" />
            <text x={L - 8} y={y(t)} className="ch-axis" textAnchor="end" dominantBaseline="middle">{compact(t)}</text>
          </g>
        ))}
        {days.map((d, i) => (i % every === 0 ? <text key={d.day} x={x(i)} y={height - 8} className="ch-axis" textAnchor="middle">{shortDay(d.day)}</text> : null))}

        {kind === "line"
          ? series.map((s) => {
              const pts = days.map((d, i) => [x(i), y(Number(d[s.key]) || 0)] as const);
              const line = pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)} ${py.toFixed(1)}`).join(" ");
              const last = pts[pts.length - 1];
              return (
                <g key={s.key}>
                  {series.length === 1 && pts.length > 1 ? <path d={`${line} L${last[0]} ${y(0)} L${pts[0][0]} ${y(0)} Z`} fill={s.color} opacity={0.1} /> : null}
                  <path d={line} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  {last ? <circle cx={last[0]} cy={last[1]} r={4} fill={s.color} stroke={SURFACE} strokeWidth={2} /> : null}
                </g>
              );
            })
          : days.map((d, i) =>
              series.map((s) => {
                const v = Number(d[s.key]) || 0;
                if (v <= 0) return null;
                const top = y(v), base = y(0), w = barW, bx = x(i) - w / 2, r = Math.min(4, w / 2, base - top);
                return <path key={`${d.day}-${s.key}`} d={`M${bx} ${base} V${top + r} Q${bx} ${top} ${bx + r} ${top} H${bx + w - r} Q${bx + w} ${top} ${bx + w} ${top + r} V${base} Z`} fill={s.color} opacity={hover === null || hover === i ? 1 : 0.55} />;
              }),
            )}

        {hover !== null && kind === "line" ? (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={T} y2={T + ph} className="ch-cross" />
            {series.map((s) => <circle key={s.key} cx={x(hover)} cy={y(Number(days[hover][s.key]) || 0)} r={4.5} fill={s.color} stroke={SURFACE} strokeWidth={2} />)}
          </g>
        ) : null}
        <rect x={L} y={T} width={pw} height={ph} fill="transparent" onMouseMove={move} onMouseEnter={move} id={`${id}-hit`} />
      </svg>
      {empty ? <div className="ch-empty">No activity in this period yet.</div> : null}
      {tip && hover !== null ? (
        <div className="ch-tip" style={{ left: `${(x(hover) / W) * 100}%`, transform: `translateX(${hover > n / 2 ? "-105%" : "5%"})` }} role="status">
          <b>{longDay(String(tip.day))}</b>
          {series.map((s) => (
            <span key={s.key}><i style={{ background: s.color }} />{s.label}: <b>{unitLabel ? `${unitLabel} ` : ""}{format(Number(tip[s.key]) || 0)}</b></span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// A ranked list: one bar per row, one hue, the value at the tip. Better than a pie for comparing parts.
export function RankedBars({ rows, color = COLORS.violet, format = (n: number) => compact(n), empty = "Nothing to show yet." }: { rows: { label: string; value: number; note?: string }[]; color?: string; format?: (n: number) => string; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length || rows.every((r) => r.value === 0)) return <p className="hint">{empty}</p>;
  return (
    <ul className="ranked">
      {rows.map((r) => (
        <li key={r.label}>
          <span className="rk-label" title={r.label}>{r.label}{r.note ? <small>{r.note}</small> : null}</span>
          <span className="rk-track"><i style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: color }} /></span>
          <b className="rk-val">{format(r.value)}</b>
        </li>
      ))}
    </ul>
  );
}

// One big number with context. Optional tone for what it says: "warn" draws the eye to something that needs action.
export function Stat({ label, value, sub, tone, href }: { label: string; value: string; sub?: string; tone?: "warn"; href?: string }) {
  const inner = (
    <>
      <small>{label}</small>
      <b className={tone === "warn" ? "warn" : undefined}>{value}</b>
      {sub ? <span>{sub}</span> : null}
    </>
  );
  return href ? <Link href={href} className="stat">{inner}</Link> : <div className="stat">{inner}</div>;
}
