/** Staff roles allowed to call admin-style APIs (client sends adminRole from portal session). */

export const STAFF_ROLE_SET = new Set([
  'admin',
  'operation_admin',
  'financial_admin',
  'coins_admin',
  'support_admin',
  'distributor',
  'distributor_staff',
  'agent'
]);

export function parseAdminRoles(adminRole) {
  return String(adminRole || '')
    .toLowerCase()
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean);
}

export function hasStaffRole(adminRole) {
  return parseAdminRoles(adminRole).some((r) => STAFF_ROLE_SET.has(r));
}

export function isPlayerViewerRole(role) {
  const r = String(role || '').toLowerCase().trim();
  return !r || r === 'user' || r === 'player';
}