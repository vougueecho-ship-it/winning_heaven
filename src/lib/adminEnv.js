/**
 * Server-only super admin credentials (use ADMIN_EMAIL + ADMIN_PASSWORD in .env).
 * Do not put ADMIN_PASSWORD in NEXT_PUBLIC_* — it would ship to the browser.
 */

import { createHash } from 'crypto';

export function getAdminEmail() {
  return String(process.env.ADMIN_EMAIL || process.env.NEXT_PUBLIC_ADMIN_EMAIL || '')
    .toLowerCase()
    .trim();
}

export function getAdminPassword() {
  return String(process.env.ADMIN_PASSWORD || '');
}

export function getAdminDisplayName() {
  const name = String(process.env.ADMIN_NAME || 'System Admin').trim();
  return name || 'System Admin';
}

/** Env-configured super admin (no hardcoded email). */
export function isEnvSuperAdminEmail(email) {
  const clean = String(email || '').toLowerCase().trim();
  const envEmail = getAdminEmail();
  return Boolean(clean && envEmail && clean === envEmail);
}

export function envAdminLoginConfigured() {
  return Boolean(getAdminEmail() && getAdminPassword());
}

/** Mongo seed users — only when env vars are set (never hardcoded passwords). */
export function buildSeedUsers() {
  const users = [];
  const email = getAdminEmail();
  const password = getAdminPassword();
  if (email && password) {
    users.push({
      name: getAdminDisplayName(),
      email,
      password,
      role: 'admin'
    });
  }
  const demoEmail = String(process.env.SEED_DEMO_PLAYER_EMAIL || '').toLowerCase().trim();
  const demoPassword = String(process.env.SEED_DEMO_PLAYER_PASSWORD || '');
  if (demoEmail && demoPassword) {
    users.push({
      name: String(process.env.SEED_DEMO_PLAYER_NAME || 'Demo Player').trim() || 'Demo Player',
      email: demoEmail,
      password: demoPassword,
      role: 'user'
    });
  }
  return users;
}

export function getBlogAdminEmail() {
  return String(process.env.BLOG_ADMIN_EMAIL || '').toLowerCase().trim();
}

export function getBlogAdminPassword() {
  return String(process.env.BLOG_ADMIN_PASSWORD || '');
}

/**
 * Changes when ADMIN_EMAIL or ADMIN_PASSWORD changes — clients must match or be logged out.
 */
export function getAdminCredentialRevision() {
  if (!envAdminLoginConfigured()) return '';
  const email = getAdminEmail();
  const password = getAdminPassword();
  const pepper = String(process.env.ADMIN_SESSION_VERSION || '').trim();
  const material = pepper ? `${pepper}\n${email}\0${password}` : `${email}\0${password}`;
  return createHash('sha256').update(material, 'utf8').digest('hex').slice(0, 32);
}

export const STAFF_PORTAL_ROLES = [
  'admin',
  'financial_admin',
  'coins_admin',
  'support_admin',
  'operation_admin'
];

export function parseUserRoles(role) {
  return String(role || '')
    .toLowerCase()
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean);
}

export function userHasStaffPortalRole(role) {
  return parseUserRoles(role).some((r) => STAFF_PORTAL_ROLES.includes(r));
}

/** When env admin is configured, every staff portal session must carry the current revision. */
/** @deprecated use isClientStaffEpochValid with getEffectiveStaffSessionEpoch(db) */
export function isStaffSessionEpochValid(credentialRevision) {
  if (!envAdminLoginConfigured()) return true;
  const current = getAdminCredentialRevision();
  const given = String(credentialRevision || '').trim();
  return Boolean(current && given && given === current);
}

export function isEnvSuperAdminSessionValid(email, credentialRevision) {
  if (!isEnvSuperAdminEmail(email)) return false;
  return isStaffSessionEpochValid(credentialRevision);
}

export function staffCredentialsChangedResponse() {
  return {
    success: true,
    valid: false,
    reason: 'credentials_changed',
    message: 'Admin credentials were updated. Please sign in again.'
  };
}