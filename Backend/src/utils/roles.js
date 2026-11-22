// A user holds one or more roles (e.g. an Instructor who is also lab staff).
// "Lab client" is not a role: any signed-in user may submit lab cases.
export const ROLES = ["Student", "Instructor", "SuperAdmin", "LabStaff"];

export const hasRole = (user, ...wanted) => (user?.roles ?? []).some((r) => wanted.includes(r));
