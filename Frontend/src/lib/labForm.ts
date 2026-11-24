import type { BridgeInput, Catalog, GroupInput, RestorationDef } from "./lab";

export const emptyGroup = (): GroupInput => ({ restoration: "", material: "", teeth: [], waxupPurpose: "", bridge: null });

export const defOf = (catalog: Catalog, name: string): RestorationDef | undefined => catalog.restorations.find((r) => r.name === name);

const retainerRole = (def?: RestorationDef) => (def?.implant ? "Implant Retainer" : "Retainer");

// Keeps a bridge's role list in step with the teeth chosen for it: new teeth start as retainers, removed teeth disappear.
export function syncGroup(group: GroupInput, catalog: Catalog): GroupInput {
  const def = defOf(catalog, group.restoration);
  if (!def?.bridge) return { ...group, bridge: null };
  const old = group.bridge ?? { connection: "Bridge", roles: [] };
  const wanted = def.implant ? ["Implant Retainer", "Pontic"] : ["Retainer", "Pontic", "Maryland Wing"];
  const roles = group.teeth.map((tooth) => {
    const found = old.roles.find((r) => r.tooth === tooth);
    return found && wanted.includes(found.role) ? found : { tooth, role: retainerRole(def) };
  });
  const bridge: BridgeInput = { ...old, roles };
  if (bridge.connection === "Splinted") bridge.roles = roles.map((r) => (r.role === "Pontic" ? { ...r, role: retainerRole(def) } : r));
  return { ...group, bridge };
}

// The same checks the server makes, so people are told what to fix before they send anything.
export function validateGroups(groups: GroupInput[], catalog: Catalog, implantLibrary: string): string | null {
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    const n = `Restoration ${i + 1}`;
    const def = defOf(catalog, g.restoration);
    if (!def) return `${n}: choose a restoration type.`;
    if (!g.material) return `${n}: choose a material.`;
    if (!g.teeth.length) return `${n}: select at least one tooth on the chart.`;
    if ((def.waxup || /waxup/i.test(g.material)) && !(g.waxupPurpose ?? "").trim()) return `${n}: say what the wax-up is for.`;
    if (def.bridge) {
      const b = g.bridge;
      if (g.teeth.length < 2) return `${n}: a bridge needs at least two teeth.`;
      if (!b) return `${n}: fill in the bridge details.`;
      const pontics = b.roles.filter((r) => r.role === "Pontic").length;
      if (pontics === b.roles.length) return `${n}: a bridge needs at least one retainer.`;
      if (b.connection === "Bridge" && pontics === 0) return `${n}: give at least one tooth the role Pontic, or choose Splinted.`;
    }
  }
  if (groups.some((g) => defOf(catalog, g.restoration)?.implant) && !implantLibrary.trim()) return "Enter the implant system / library (needed for implant work).";
  return null;
}

// Only complete groups can be priced.
export const pricedGroups = (groups: GroupInput[], catalog: Catalog) =>
  groups.filter((g) => defOf(catalog, g.restoration) && g.material && g.teeth.length);

// What the server wants for one group.
export const toApiGroup = (g: GroupInput) => ({
  restoration: g.restoration,
  material: g.material,
  teeth: g.teeth,
  ...(g.waxupPurpose?.trim() ? { waxupPurpose: g.waxupPurpose.trim() } : {}),
  ...(g.bridge ? { bridge: { connection: g.bridge.connection, ...(g.bridge.ponticDesign ? { ponticDesign: g.bridge.ponticDesign } : {}), ...(g.bridge.notes?.trim() ? { notes: g.bridge.notes.trim() } : {}), roles: g.bridge.roles } } : {}),
});
