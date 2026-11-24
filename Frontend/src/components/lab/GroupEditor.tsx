"use client";

import { Plus, Trash2 } from "lucide-react";
import { GROUP_COLORS, labelFor, type Catalog, type GroupInput, type Notation } from "@/lib/lab";
import { defOf, emptyGroup, syncGroup } from "@/lib/labForm";

type Props = {
  catalog: Catalog;
  notation: Notation;
  groups: GroupInput[];
  active: number;
  setActive: (i: number) => void;
  onChange: (groups: GroupInput[]) => void;
};

// The list of restorations in a case, and the form for the one being edited.
// Teeth are chosen on the chart; everything else about a restoration is chosen here.
export default function GroupEditor({ catalog, notation, groups, active, setActive, onChange }: Props) {
  const g = groups[active];
  const def = defOf(catalog, g.restoration);
  const isWax = def?.waxup || /waxup/i.test(g.material);
  const update = (patch: Partial<GroupInput>) => onChange(groups.map((x, i) => (i === active ? syncGroup({ ...x, ...patch }, catalog) : x)));
  const bridge = g.bridge;
  const hasPontic = bridge?.roles.some((r) => r.role === "Pontic");
  const roleChoices = def?.implant ? ["Implant Retainer", "Pontic"] : ["Retainer", "Pontic", "Maryland Wing"];
  const toothById = Object.fromEntries(catalog.teeth.map((t) => [t.id, t]));

  function add() {
    onChange([...groups, emptyGroup()]);
    setActive(groups.length);
  }
  function remove() {
    if (groups.length === 1) return;
    onChange(groups.filter((_, i) => i !== active));
    setActive(Math.max(0, active - 1));
  }

  return (
    <div className="stack" style={{ gap: "1.1rem" }}>
      <div className="group-tabs" role="tablist" aria-label="Restorations in this case">
        {groups.map((x, i) => (
          <button key={i} type="button" role="tab" aria-selected={i === active} className="group-tab" style={{ ["--c" as string]: GROUP_COLORS[i % GROUP_COLORS.length] }} onClick={() => setActive(i)}>
            <b>{String(i + 1).padStart(2, "0")}</b>
            <span>{x.restoration || "New restoration"}</span>
            <small>{x.teeth.length} {x.teeth.length === 1 ? "tooth" : "teeth"}</small>
          </button>
        ))}
        <button type="button" className="group-add" onClick={add}>
          <Plus size={16} /> Add restoration
        </button>
      </div>

      <div className="card" style={{ ["--c" as string]: GROUP_COLORS[active % GROUP_COLORS.length], borderColor: "var(--c)" }}>
        <div className="row" style={{ justifyContent: "space-between", marginBottom: "1rem" }}>
          <h3>Restoration {active + 1}</h3>
          {groups.length > 1 ? (
            <button type="button" className="btn btn-sm btn-danger" onClick={remove}>
              <Trash2 size={14} /> Remove
            </button>
          ) : null}
        </div>

        <div className="grid grid-2" style={{ gap: "0 1.2rem" }}>
          <label className="field">
            <span>Restoration type</span>
            <select className="input" value={g.restoration} onChange={(e) => update({ restoration: e.target.value })}>
              <option value="">Choose…</option>
              {catalog.restorations.map((r) => (
                <option key={r.name} value={r.name}>
                  {r.name}
                  {r.priced ? "" : " (price on request)"}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Material / workflow</span>
            <select className="input" value={g.material} onChange={(e) => update({ material: e.target.value })}>
              <option value="">Choose…</option>
              {catalog.materials.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
        </div>

        {isWax ? (
          <label className="field">
            <span>Wax-up purpose</span>
            <input className="input" value={g.waxupPurpose ?? ""} onChange={(e) => update({ waxupPurpose: e.target.value })} placeholder="e.g. Diagnostic, functional, full-arch" />
          </label>
        ) : null}

        <div className="field" style={{ marginBottom: bridge ? "1.1rem" : 0 }}>
          <span>Teeth (choose them on the chart)</span>
          <div className="chips">
            {g.teeth.length ? (
              g.teeth.map((id) => (
                <span key={id} className="chip">
                  {labelFor([id], catalog.teeth, notation)}
                </span>
              ))
            ) : (
              <span className="hint">No teeth selected yet. Click teeth on the chart.</span>
            )}
          </div>
        </div>

        {def?.bridge && bridge ? (
          <div className="bridge">
            <p className="eyebrow" style={{ marginBottom: "0.8rem" }}>{def.implant ? "Implant bridge" : "Tooth-supported bridge"}</p>
            {g.teeth.length < 2 ? <p className="hint" style={{ marginBottom: "0.8rem" }}>Select at least two teeth for a bridge.</p> : null}
            <div className="grid grid-2" style={{ gap: "0 1.2rem" }}>
              <label className="field">
                <span>Connection</span>
                <select className="input" value={bridge.connection} onChange={(e) => update({ bridge: { ...bridge, connection: e.target.value } })}>
                  {catalog.bridge.connections.map((c) => (
                    <option key={c} value={c}>
                      {c === "Bridge" ? "Bridge: retainers and pontics" : "Splinted: retainers only"}
                    </option>
                  ))}
                </select>
              </label>
              {hasPontic ? (
                <label className="field">
                  <span>Pontic design</span>
                  <select className="input" value={bridge.ponticDesign ?? ""} onChange={(e) => update({ bridge: { ...bridge, ponticDesign: e.target.value || undefined } })}>
                    <option value="">Let EDS choose</option>
                    {catalog.bridge.ponticDesigns.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
            <div className="roles">
              {bridge.roles.map((r) => (
                <div key={r.tooth} className="role">
                  <b>{labelFor([r.tooth], catalog.teeth, notation)}</b>
                  <div className="seg">
                    {roleChoices.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={r.role === c}
                        disabled={bridge.connection === "Splinted" && c === "Pontic"}
                        onClick={() => update({ bridge: { ...bridge, roles: bridge.roles.map((x) => (x.tooth === r.tooth ? { ...x, role: c } : x)) } })}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                  <small className="hint">{toothById[r.tooth]?.arch} {toothById[r.tooth]?.quadrant}</small>
                </div>
              ))}
            </div>
            <label className="field" style={{ marginTop: "1rem", marginBottom: 0 }}>
              <span>Bridge notes (optional)</span>
              <textarea className="input" rows={2} value={bridge.notes ?? ""} onChange={(e) => update({ bridge: { ...bridge, notes: e.target.value } })} />
            </label>
          </div>
        ) : null}

        {def && !def.priced ? <p className="alert alert-info" style={{ marginTop: "1rem", marginBottom: 0 }}>There is no published price for this one. EDS will confirm the price after you send the case.</p> : null}
      </div>
    </div>
  );
}
