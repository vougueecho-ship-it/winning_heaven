/**
 * PM2 process file — keep a SINGLE Node instance.
 * Loads /var/www/WinningHeaven/.env.local into process env so SMTP/Mongo
 * always match the file (Next won't get stale PM2 env overriding it).
 *
 * Usage on VPS:
 *   cd /var/www/WinningHeaven
 *   npm run build
 *   pm2 delete winning-heaven
 *   pm2 start ecosystem.config.cjs
 *   pm2 save
 *
 * After changing ADMIN_EMAIL / ADMIN_PASSWORD in .env.local:
 *   npm run build   # if you changed NEXT_PUBLIC_* too
 *   pm2 restart ecosystem.config.cjs --update-env
 */
const fs = require('fs');
const path = require('path');

const cwd = process.cwd();
const envFromFile = {};

try {
  const raw = fs.readFileSync(path.join(cwd, '.env.local'), 'utf8');
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    // Strip wrapping quotes from nano/paste
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    envFromFile[key] = val;
  }
} catch (err) {
  console.warn('[ecosystem] could not read .env.local:', err.message);
}

module.exports = {
  apps: [
    {
      name: 'winning-heaven',
      cwd,
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3000',
      node_args: '--max-old-space-size=512',
      instances: 1,
      exec_mode: 'fork',
      max_memory_restart: '750M',
      exp_backoff_restart_delay: 100,
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
        ...envFromFile
      }
    }
  ]
};
