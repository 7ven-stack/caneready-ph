// Single feature gate for Planting / New Map Projects.
// Change PLANTING_PROJECTS_ADMIN_ONLY to false when ready to expose planting views to read-only accounts.
export const PLANTING_PROJECTS_ADMIN_ONLY = true;

export function canAccessPlantingProjects({
  isReadOnly = true,
  adminOnly = PLANTING_PROJECTS_ADMIN_ONLY,
} = {}) {
  return adminOnly ? !Boolean(isReadOnly) : true;
}
