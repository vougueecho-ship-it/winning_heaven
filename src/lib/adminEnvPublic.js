/**
 * Client-safe admin identity (NEXT_PUBLIC_* only — never passwords).
 */

export function getPublicAdminEmail() {
  return String(process.env.NEXT_PUBLIC_ADMIN_EMAIL || '').toLowerCase().trim();
}

export function getPublicAdminDisplayName() {
  const name = String(process.env.NEXT_PUBLIC_ADMIN_NAME || 'System Admin').trim();
  return name || 'System Admin';
}

export function isPublicSuperAdminEmail(email) {
  const clean = String(email || '').toLowerCase().trim();
  const pub = getPublicAdminEmail();
  return Boolean(pub && clean === pub);
}

/** Fallback for audit fields when admin session email is missing. */
export function getStaffAuditEmail(fallback = 'staff') {
  return getPublicAdminEmail() || fallback;
}