import { createRequire } from 'node:module';
import path from 'node:path';
import { countryCodeToFlag, countryDisplayName } from './countryDisplay';

const requireGeoip = createRequire(path.join(process.cwd(), 'package.json'));

export function clientIpFromHeaders(headers) {
  if (!headers) return '';
  const raw =
    headers.get('x-forwarded-for') ||
    headers.get('cf-connecting-ip') ||
    headers.get('x-real-ip') ||
    '';
  return String(raw).split(',')[0].trim();
}

/** Cloudflare sends ISO country on the edge. */
export function countryCodeFromHeaders(headers) {
  if (!headers) return '';
  const cf = headers.get('cf-ipcountry');
  if (cf && /^[a-z]{2}$/i.test(cf)) {
    const up = cf.toUpperCase();
    if (up !== 'XX' && up !== 'T1') return up;
  }
  return '';
}

let geoipLite = null;
let geoipLoadFailed = false;

function loadGeoIpLite() {
  if (geoipLite || geoipLoadFailed) return geoipLite;
  try {
    geoipLite = requireGeoip('geoip-lite');
  } catch {
    geoipLoadFailed = true;
    geoipLite = null;
  }
  return geoipLite;
}

export function lookupCountryFromIp(ip) {
  let clean = String(ip || '').trim();
  if (clean.startsWith('::ffff:')) clean = clean.slice(7);
  if (!clean || clean === '127.0.0.1' || clean === '::1') return '';
  const lib = loadGeoIpLite();
  if (!lib) return '';
  try {
    const hit = lib.lookup(clean);
    return hit?.country ? String(hit.country).toUpperCase() : '';
  } catch {
    return '';
  }
}

export function effectiveLoginIp(user) {
  const last = String(user?.lastLoginIp || '').trim();
  const reg = String(user?.registrationIp || '').trim();
  if (last && last !== '127.0.0.1' && last !== '::1') return last;
  if (reg && reg !== '127.0.0.1' && reg !== '::1') return reg;
  return last || reg;
}

export function effectiveLoginCountry(user) {
  const stored = String(user?.lastLoginCountry || user?.registrationCountry || '')
    .trim()
    .toUpperCase();
  if (/^[A-Z]{2}$/.test(stored)) return stored;
  return lookupCountryFromIp(effectiveLoginIp(user));
}

export function attachLoginMetaFields(user) {
  const loginIp = effectiveLoginIp(user);
  const loginCountry = effectiveLoginCountry(user);
  return {
    ...user,
    loginIp,
    loginCountry,
    loginCountryFlag: countryCodeToFlag(loginCountry),
    loginCountryName: countryDisplayName(loginCountry)
  };
}

const INVALID_IPS = new Set(['', '127.0.0.1', '::1']);

export function isUsablePlayerIp(ip) {
  const v = String(ip || '').trim();
  return v && !INVALID_IPS.has(v);
}

/** Shared IP counts for a page of users (within optional base match). */
export async function countSharedIpsForUsers(usersCollection, users, baseMatch = {}) {
  const ips = [...new Set(users.map((u) => effectiveLoginIp(u)).filter(isUsablePlayerIp))];
  if (!ips.length) return {};

  const rows = await usersCollection
    .aggregate([
      { $match: baseMatch },
      {
        $addFields: {
          effIp: {
            $cond: [
              {
                $and: [
                  { $ne: ['$lastLoginIp', ''] },
                  { $ifNull: ['$lastLoginIp', false] }
                ]
              },
              '$lastLoginIp',
              { $ifNull: ['$registrationIp', ''] }
            ]
          }
        }
      },
      { $match: { effIp: { $in: ips } } },
      { $group: { _id: '$effIp', count: { $sum: 1 } } }
    ])
    .toArray();

  return Object.fromEntries(rows.map((r) => [r._id, r.count]));
}

export async function findDuplicateLoginIps(usersCollection, baseMatch = {}) {
  const rows = await usersCollection
    .aggregate([
      { $match: baseMatch },
      {
        $addFields: {
          effIp: {
            $cond: [
              {
                $and: [
                  { $ne: ['$lastLoginIp', ''] },
                  { $ifNull: ['$lastLoginIp', false] }
                ]
              },
              '$lastLoginIp',
              { $ifNull: ['$registrationIp', ''] }
            ]
          }
        }
      },
      { $match: { effIp: { $nin: ['', null, '127.0.0.1', '::1'] } } },
      { $group: { _id: '$effIp', count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } }
    ])
    .toArray();
  return rows.map((r) => r._id);
}