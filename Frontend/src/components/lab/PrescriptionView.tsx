"use client";

import { labelFor, type Catalog, type LabCase } from "@/lib/lab";

// The prescription of a case, read-only. Used by customers, designers and SuperAdmin.
export default function PrescriptionView({ c, catalog }: { c: LabCase; catalog?: Catalog }) {
  const t = (ids: string[]) => (catalog ? labelFor(ids, catalog.teeth, c.notation) : ids.join(", "));
  return (
    <section className="card">
      <h3 style={{ marginBottom: "1rem" }}>Prescription</h3>
      <dl className="summary">
        {c.groups.map((g, i) => (
          <div key={i} style={{ display: "contents" }}>
            <dt>Restoration {i + 1}</dt>
            <dd>
              {g.restoration} · {g.material}
              <small className="hint" style={{ display: "block" }}>
                Teeth: {t(g.teeth)}
                {g.waxupPurpose ? ` · Wax-up: ${g.waxupPurpose}` : ""}
              </small>
              {g.bridge ? (
                <small className="hint" style={{ display: "block" }}>
                  {g.bridge.connection}: {g.bridge.roles.map((r) => `${t([r.tooth])} ${r.role}`).join(", ")}
                  {g.bridge.ponticDesign ? ` · Pontic: ${g.bridge.ponticDesign}` : ""}
                  {g.bridge.notes ? ` · ${g.bridge.notes}` : ""}
                </small>
              ) : null}
            </dd>
          </div>
        ))}
        {c.implantLibrary ? (
          <>
            <dt>Implant library</dt>
            <dd>
              {c.implantLibrary}
              {c.scanbody ? ` · ${c.scanbody}` : ""}
            </dd>
          </>
        ) : null}
        {c.occlusion || c.contacts ? (
          <>
            <dt>Occlusion · contacts</dt>
            <dd>{[c.occlusion, c.contacts].filter(Boolean).join(" · ")}</dd>
          </>
        ) : null}
        <dt>Options</dt>
        <dd>{[c.pinkPorcelain && "Pink porcelain", c.rush && "Rush", c.requireDesignApproval && "Design approval", c.physicalDelivery && "Physical delivery"].filter(Boolean).join(" · ") || "None"}</dd>
        {c.instructions ? (
          <>
            <dt>Instructions</dt>
            <dd style={{ whiteSpace: "pre-wrap" }}>{c.instructions}</dd>
          </>
        ) : null}
      </dl>
    </section>
  );
}
