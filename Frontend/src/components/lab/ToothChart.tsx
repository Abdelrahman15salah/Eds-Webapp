"use client";

import { GROUP_COLORS, toothLabel, type Notation, type Tooth } from "@/lib/lab";

const W = 900;
const H = 600;
const CX = W / 2;
// Teeth sit on two ellipses: the upper arch opens downwards, the lower arch upwards.
const UPPER = { cy: 285, rx: 345, ry: 235 };
const LOWER = { cy: 315, rx: 345, ry: 235 };
const ANGLES = Array.from({ length: 16 }, (_, i) => 172 - (i * (172 - 8)) / 15); // degrees, left to right
// Wider teeth at the back of the mouth, narrower at the front.
const SIZE: Record<number, [number, number]> = { 8: [54, 46], 7: [56, 48], 6: [60, 50], 5: [42, 40], 4: [42, 40], 3: [38, 46], 2: [34, 44], 1: [38, 46] };

// Order of the 16 teeth of each arch as the dentist sees them: patient's right on the left of the picture.
const UPPER_ORDER = ["UR8", "UR7", "UR6", "UR5", "UR4", "UR3", "UR2", "UR1", "UL1", "UL2", "UL3", "UL4", "UL5", "UL6", "UL7", "UL8"];
const LOWER_ORDER = ["LR8", "LR7", "LR6", "LR5", "LR4", "LR3", "LR2", "LR1", "LL1", "LL2", "LL3", "LL4", "LL5", "LL6", "LL7", "LL8"];

type Props = {
  teeth: Tooth[];
  notation: Notation;
  groups: { teeth: string[] }[]; // which teeth each restoration group owns
  active: number; // the group being edited
  onToggle: (toothId: string) => void;
  readOnly?: boolean;
};

export default function ToothChart({ teeth, notation, groups, active, onToggle, readOnly }: Props) {
  const by = Object.fromEntries(teeth.map((t) => [t.id, t]));
  const owner = (id: string) => groups.findIndex((g) => g.teeth.includes(id));

  const place = (order: string[], arch: typeof UPPER, lower: boolean) =>
    order.map((id, i) => {
      const a = (ANGLES[i] * Math.PI) / 180;
      const x = CX + arch.rx * Math.cos(a);
      const y = lower ? arch.cy + arch.ry * Math.sin(a) : arch.cy - arch.ry * Math.sin(a);
      const rot = lower ? ANGLES[i] - 90 : 90 - ANGLES[i];
      return { id, x, y, rot, tooth: by[id] };
    });

  const all = [...place(UPPER_ORDER, UPPER, false), ...place(LOWER_ORDER, LOWER, true)].filter((p) => p.tooth);

  return (
    <div className="chart-wrap">
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="group" aria-label="Tooth chart">
      <defs>
        <linearGradient id="toothFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3a2a4a" />
          <stop offset="1" stopColor="#241830" />
        </linearGradient>
      </defs>
      <line x1={CX} y1={40} x2={CX} y2={H - 40} className="chart-mid" />
      <line x1={70} y1={H / 2} x2={W - 70} y2={H / 2} className="chart-mid" />
      <text x={CX} y={26} className="chart-side">UPPER</text>
      <text x={CX} y={H - 12} className="chart-side">LOWER</text>
      <text x={34} y={H / 2 - 8} className="chart-side">RIGHT</text>
      <text x={W - 34} y={H / 2 - 8} className="chart-side">LEFT</text>

      {all.map(({ id, x, y, rot, tooth }) => {
        const [w, h] = SIZE[tooth.position].map((n) => n * 1.2);
        const g = owner(id);
        const mine = g === active;
        const taken = g >= 0 && !mine;
        const color = g >= 0 ? GROUP_COLORS[g % GROUP_COLORS.length] : "#aaa0af";
        const label = toothLabel(tooth, notation);
        const clickable = !readOnly && !taken;
        return (
          <g
            key={id}
            transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}
            className="tooth"
            data-state={mine ? "mine" : taken ? "taken" : "free"}
            data-clickable={clickable}
            role={readOnly ? "img" : "button"}
            tabIndex={clickable ? 0 : -1}
            aria-pressed={readOnly ? undefined : mine}
            aria-disabled={taken || undefined}
            aria-label={`Tooth ${tooth.fdi}${g >= 0 ? `, restoration ${g + 1}` : ""}`}
            onClick={() => clickable && onToggle(id)}
            onKeyDown={(e) => clickable && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onToggle(id))}
          >
            <rect
              x={-w / 2}
              y={-h / 2}
              width={w}
              height={h}
              rx={Math.min(w, h) * 0.38}
              transform={`rotate(${rot.toFixed(1)})`}
              fill={mine ? color : "url(#toothFill)"}
              fillOpacity={mine ? 0.95 : 1}
              stroke={color}
              strokeOpacity={g >= 0 ? 1 : 0.4}
              strokeWidth={mine ? 2.5 : g >= 0 ? 2 : 1.2}
            />
            <text className="tooth-label" fill={mine ? "#1a0d22" : g >= 0 ? color : "#eee8f0"} fontSize={label.length > 3 ? 13 : 16}>
              {label}
            </text>
            {g >= 0 ? <circle r={7} cx={w / 2 - 3} cy={-h / 2 + 3} fill={color} className="tooth-dot" /> : null}
            {g >= 0 ? <text x={w / 2 - 3} y={-h / 2 + 3.5} className="tooth-num">{g + 1}</text> : null}
          </g>
        );
      })}
    </svg>
    </div>
  );
}
