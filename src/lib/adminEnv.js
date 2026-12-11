/**
 * Server-only super admin credentials (use ADMIN_EMAIL + ADMIN_PASSWORD in .env).
 * Do not put ADMIN_PASSWORD in NEXT_PUBLIC_* — it would ship to the browser.
 */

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