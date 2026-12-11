/** Non-guessable HQ admin URL segment (override via env on production). */
export const DEFAULT_ADMIN_PORTAL_SLUG = 'hq-w7n3k9m2-portal';

const LEGACY_ADMIN_PREFIX = '/admin';

function normalizePortalSlug(raw) {
  const slug = String(raw || '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '');
  return slug || 'admin';
}

export function getAdminPortalSlug() {
  const fromEnv =
    process.env.ADMIN_PORTAL_PATH ||
    process.env.NEXT_PUBLIC_ADMIN_PORTAL_PATH ||
    (typeof window !== 'undefined' ? process.env.NEXT_PUBLIC_ADMIN_PORTAL_PATH : '');

  if (fromEnv) return normalizePortalSlug(fromEnv);

  if (process.env.NODE_ENV === 'production') {
    return DEFAULT_ADMIN_PORTAL_SLUG;
  }
  return 'admin';
}

export function getAdminPortalBasePath() {
  return `/${getAdminPortalSlug()}`;
}

export function isPublicAdminPath(pathname = '') {
  const path = String(pathname || '');
  const slug = getAdminPortalSlug();
  const base = `/${slug}`;
  return path === base || path.startsWith(`${base}/`);
}

export function isLegacyAdminPath(pathname = '') {
  const path = String(pathname || '');
  return path === LEGACY_ADMIN_PREFIX || path.startsWith(`${LEGACY_ADMIN_PREFIX}/`);
}

/** Block guessing /admin when a custom slug is configured. */
export function shouldBlockLegacyAdminUrl() {
  return getAdminPortalSlug() !== 'admin';
}

/** Push / in-app links stored as internal /admin/... → public secret path. */
export function toPublicAdminPortalPath(internalPath) {
  const base = getAdminPortalBasePath();
  if (!internalPath) return base;
  const path = String(internalPath);
  if (path === LEGACY_ADMIN_PREFIX) return base;
  if (path.startsWith(`${LEGACY_ADMIN_PREFIX}/`)) {
    return `${base}${path.slice(LEGACY_ADMIN_PREFIX.length)}`;
  }
  return path;
}

export function pathnameMatchesAdminShell(pathname = '') {
  return isPublicAdminPath(pathname) || isLegacyAdminPath(pathname);
}