import { createHmac, timingSafeEqual } from 'crypto';
import { NextResponse } from 'next/server';
import { parseAdminRoles, STAFF_ROLE_SET } from './apiStaffAuth';
import { getAdminDisplayName, isEnvSuperAdminEmail } from './adminEnv';
import { getEffectiveStaffSessionEpoch } from './staffSessionEpoch';

const STAFF_PORTAL_ROLES = [
  'admin',
  'operation_admin',
  'financial_admin',
  'coins_admin',
  'support_admin'
];

export { STAFF_PORTAL_ROLES };

function signingSecret() {
  return (
    process.env.STAFF_API_SIGNING_SECRET ||
    process.env.ADMIN_PASSWORD ||
    ''
  );
}

export function createStaffApiToken(email, roleCsv, epoch) {
  const secret = signingSecret();
  const cleanEmail = String(email || '').toLowerCase().trim();
  const epochStr = String(epoch || '').trim();
  if (!secret || !cleanEmail || !epochStr) return '';
  const payload = `${epochStr}:${cleanEmail}:${String(roleCsv || '').toLowerCase().trim()}`;
  return createHmac('sha256', secret).update(payload).digest('hex');
}

export function verifyStaffApiToken(email, roleCsv, epoch, token) {
  const expected = createStaffApiToken(email, roleCsv, epoch);
  const given = String(token || '').trim();
  if (!expected || !given) return false;
  try {
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(given, 'hex');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return expected === given;
  }
}

export async function resolveAccountIdentity(db, email) {
  const clean = String(email || '').toLowerCase().trim();
  if (!clean) return null;

  if (isEnvSuperAdminEmail(clean)) {
    return {
      email: clean,
      role: 'admin',
      name: getAdminDisplayName(),
      distributorId: '',
      source: 'env'
    };
  }

  const user = await db.collection('users').findOne(
    { email: clean },
    { projection: { email: 1, role: 1, name: 1, distributorId: 1, status: 1 } }
  );
  if (user) {
    if (String(user.status || '').toUpperCase() === 'SUSPENDED') return null;
    return {
      email: clean,
      role: user.role || 'user',
      name: user.name || '',
      distributorId: user.distributorId || '',
      source: 'user'
    };
  }

  const distributor = await db.collection('distributors').findOne(
    { email: clean },
    { projection: { email: 1, id: 1, name: 1, status: 1 } }
  );
  if (distributor) {
    if (String(distributor.status || '').toUpperCase() === 'SUSPENDED') return null;
    return {
      email: clean,
      role: 'distributor',
      name: distributor.name || '',
      distributorId: distributor.id || '',
      source: 'distributor'
    };
  }

  const agent = await db.collection('agents').findOne(
    { email: clean },
    { projection: { email: 1, name: 1, status: 1 } }
  );
  if (agent) {
    if (String(agent.status || '').toUpperCase() === 'SUSPENDED') return null;
    return {
      email: clean,
      role: 'agent',
      name: agent.name || '',
      distributorId: '',
      source: 'agent'
    };
  }

  return null;
}

export function readStaffAuthFromSearchParams(searchParams) {
  return {
    adminEmail: String(searchParams.get('adminEmail') || searchParams.get('viewerEmail') || '')
      .toLowerCase()
      .trim(),
    staffToken: String(searchParams.get('staffToken') || '').trim(),
    adminRole: String(searchParams.get('adminRole') || '').trim(),
    adminDistributorId: String(searchParams.get('adminDistributorId') || '').trim()
  };
}

export function readStaffAuthFromBody(body) {
  const o = body && typeof body === 'object' ? body : {};
  return {
    adminEmail: String(o.adminEmail || o.viewerEmail || '').toLowerCase().trim(),
    staffToken: String(o.staffToken || '').trim(),
    adminRole: String(o.adminRole || '').trim(),
    adminDistributorId: String(o.adminDistributorId || '').trim()
  };
}

/** Merge query + JSON body auth (mutations: DELETE often uses query params). */
export function mergeStaffAuth(searchParams, body) {
  const q = readStaffAuthFromSearchParams(searchParams);
  const b = readStaffAuthFromBody(body);
  return {
    adminEmail: b.adminEmail || q.adminEmail,
    staffToken: b.staffToken || q.staffToken,
    adminRole: b.adminRole || q.adminRole,
    adminDistributorId: b.adminDistributorId || q.adminDistributorId
  };
}

function rolesIncludeStaff(roleCsv) {
  return parseAdminRoles(roleCsv).some((r) => STAFF_ROLE_SET.has(r) && r !== 'user');
}

/**
 * Verifies signed staff/session token tied to env epoch (password change invalidates tokens).
 */
export async function verifySessionAuth(db, auth) {
  const email = auth.adminEmail;
  const token = auth.staffToken;
  if (!email || !token) {
    return { ok: false, status: 401, message: 'Sign in required.' };
  }

  const identity = await resolveAccountIdentity(db, email);
  if (!identity) {
    return { ok: false, status: 403, message: 'Access denied.' };
  }

  const epoch = await getEffectiveStaffSessionEpoch(db);
  if (!verifyStaffApiToken(email, identity.role, epoch, token)) {
    return { ok: false, status: 403, message: 'Session expired. Please sign in again.' };
  }

  return { ok: true, identity, epoch };
}

export async function requireStaffPortalAccess(db, auth, { superAdminOnly = false } = {}) {
  const session = await verifySessionAuth(db, auth);
  if (!session.ok) return session;

  const roles = parseAdminRoles(session.identity.role);
  const isSuper = roles.includes('admin') || isEnvSuperAdminEmail(session.identity.email);
  const isStaffPortal = roles.some((r) => STAFF_PORTAL_ROLES.includes(r));

  if (superAdminOnly && !isSuper) {
    return { ok: false, status: 403, message: 'Super Admin access required.' };
  }

  if (!isStaffPortal && !isSuper && !roles.includes('distributor') && !roles.includes('distributor_staff')) {
    return { ok: false, status: 403, message: 'Staff access required.' };
  }

  return { ok: true, identity: session.identity };
}

export async function requireStaffOrSelfAccess(db, auth, targetEmail) {
  const target = String(targetEmail || '').toLowerCase().trim();
  const session = await verifySessionAuth(db, auth);
  if (!session.ok) return session;

  const roles = parseAdminRoles(session.identity.role);
  const isSuper = roles.includes('admin') || isEnvSuperAdminEmail(session.identity.email);
  if (isSuper || roles.some((r) => STAFF_PORTAL_ROLES.includes(r))) {
    return { ok: true, identity: session.identity, asStaff: true };
  }
  if (roles.includes('distributor') || roles.includes('distributor_staff')) {
    if (!target) {
      return { ok: false, status: 403, message: 'Access denied.' };
    }
    const own = String(session.identity.distributorId || '').trim();
    const player = await db.collection('users').findOne(
      { email: target },
      { projection: { distributorId: 1, role: 1 } }
    );
    if (player && String(player.distributorId || '').trim() === own) {
      return { ok: true, identity: session.identity, asStaff: true };
    }
    return { ok: false, status: 403, message: 'Access denied.' };
  }
  if (target && session.identity.email === target) {
    return { ok: true, identity: session.identity, asStaff: false };
  }
  return { ok: false, status: 403, message: 'Access denied.' };
}

/** HQ staff portal **or** distributor session scoped to distributorId. */
export async function requireStaffPortalOrDistributor(db, auth, distributorId = '') {
  const session = await verifySessionAuth(db, auth);
  if (!session.ok) return session;

  const roles = parseAdminRoles(session.identity.role);
  const isSuper = roles.includes('admin') || isEnvSuperAdminEmail(session.identity.email);
  const isStaffPortal = roles.some((r) => STAFF_PORTAL_ROLES.includes(r));

  if (isSuper || isStaffPortal) {
    return { ok: true, identity: session.identity, asStaff: true };
  }

  const want = String(distributorId || auth.adminDistributorId || '').trim();
  const own = String(session.identity.distributorId || '').trim();
  if ((roles.includes('distributor') || roles.includes('distributor_staff')) && want && own === want) {
    return { ok: true, identity: session.identity, asDistributor: true };
  }

  return { ok: false, status: 403, message: 'Access denied.' };
}

export function authFailureResponse(result) {
  return NextResponse.json(
    { success: false, message: result.message || 'Access denied.' },
    { status: result.status || 403 }
  );
}

export function issueSessionTokenForIdentity(email, role, epoch) {
  return createStaffApiToken(email, role, epoch);
}

export function hasLegacyStaffRoleBypass() {
  return process.env.ALLOW_LEGACY_ADMIN_ROLE_AUTH === 'true';
}