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

export function userHasStaffPortalRoleClient(role) {
  return parseUserRoles(role).some((r) => STAFF_PORTAL_ROLES.includes(r));
}

export function pickCredentialRevision(record) {
  return String(record?.credentialRevision || record?.staffSessionEpoch || '').trim();
}

export function readPlayerSessionRecord() {
  try {
    const raw = localStorage.getItem('winning_heaven_session');
    if (!raw || raw === 'null') return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function readDistributorSessionRecord() {
  try {
    const raw = localStorage.getItem('winning_heaven_distributor_session');
    if (!raw || raw === 'null') return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function readActiveSessionRecord() {
  return (
    readAdminSessionRecord() ||
    readDistributorSessionRecord() ||
    readPlayerSessionRecord()
  );
}

/** Attach signed session params for protected /api routes */
export function appendSessionAuthToUrl(url) {
  if (!url || typeof url !== 'string' || !url.startsWith('/api/')) return url;
  if (typeof window === 'undefined') return url;

  try {
    const session = readActiveSessionRecord();
    if (!session?.email || !session?.staffToken) return url;

    const base = window.location.origin;
    const u = new URL(url, base);
    if (!u.searchParams.get('adminEmail')) {
      u.searchParams.set('adminEmail', session.email);
    }
    if (!u.searchParams.get('staffToken')) {
      u.searchParams.set('staffToken', session.staffToken);
    }
    if (session.role && !u.searchParams.get('adminRole')) {
      u.searchParams.set('adminRole', session.role);
    }
    const distId = session.distributorId || session.id;
    if (distId && !u.searchParams.get('adminDistributorId')) {
      u.searchParams.set('adminDistributorId', distId);
    }
    return `${u.pathname}${u.search}`;
  } catch {
    return url;
  }
}

/** Lazy-loaded chat attachments require signed query params; inline data URLs stay as-is. */
export function resolveProtectedMediaUrl(url) {
  if (!url || typeof url !== 'string') return '';
  if (url.startsWith('data:') || url.startsWith('blob:')) return url;
  return appendSessionAuthToUrl(url);
}

export function readAdminSessionRecord() {
  try {
    const raw = localStorage.getItem('winning_heaven_admin_session');
    if (!raw || raw === 'active') return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function readCredentialRevisionForEmail(email) {
  const clean = String(email || '').toLowerCase().trim();
  if (!clean) return '';

  const admin = readAdminSessionRecord();
  if (admin && String(admin?.email || '').toLowerCase().trim() === clean) {
    const rev = pickCredentialRevision(admin);
    if (rev) return rev;
  }

  try {
    const playerRaw = localStorage.getItem('winning_heaven_session');
    if (playerRaw && playerRaw !== 'null') {
      const player = JSON.parse(playerRaw);
      if (String(player?.email || '').toLowerCase().trim() === clean) {
        return pickCredentialRevision(player);
      }
    }
  } catch {
    /* ignore */
  }

  return '';
}

export function clearAllStaffSessions() {
  const keys = [
    'winning_heaven_admin_session',
    'winning_heaven_session',
    'winning_heaven_distributor_session',
    'winning_heaven_agent_session'
  ];
  for (const key of keys) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }
  try {
    localStorage.setItem('winning_heaven_session', 'null');
  } catch {
    /* ignore */
  }
}

export function readStaffRoleForEmail(email) {
  const clean = String(email || '').toLowerCase().trim();
  if (!clean) return '';

  const admin = readAdminSessionRecord();
  if (admin && String(admin?.email || '').toLowerCase().trim() === clean) {
    return admin.role || '';
  }

  try {
    const playerRaw = localStorage.getItem('winning_heaven_session');
    if (playerRaw && playerRaw !== 'null') {
      const player = JSON.parse(playerRaw);
      if (String(player?.email || '').toLowerCase().trim() === clean) {
        return player.role || '';
      }
    }
  } catch {
    /* ignore */
  }

  return '';
}

/** Returns false when staff must re-login (epoch missing or stale). */
export async function validateStaffEpochForEmail(email) {
  const clean = String(email || '').toLowerCase().trim();
  if (!clean) return true;

  const role = readStaffRoleForEmail(clean);
  if (!userHasStaffPortalRoleClient(role)) {
    return true;
  }

  const localRevision = readCredentialRevisionForEmail(clean);
  const res = await fetch('/api/auth/staff-session-epoch', { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  const serverEpoch = String(data?.epoch || '').trim();
  if (!serverEpoch) return true;
  return Boolean(localRevision && localRevision === serverEpoch);
}