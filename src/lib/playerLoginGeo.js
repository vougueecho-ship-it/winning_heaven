import {
  attachLoginMetaFields,
  countSharedIpsForUsers,
  effectiveLoginIp,
  isUsablePlayerIp
} from './ipGeo';

export function normalizeIp(raw) {
  let ip = String(raw || '').trim();
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  return ip;
}

/** Latest player IP from deviceSessions when user doc has none. */
export async function buildLatestSessionIpMap(db, emails = []) {
  const list = [...new Set(emails.map((e) => String(e || '').toLowerCase().trim()).filter(Boolean))];
  const map = new Map();
  if (!list.length) return map;

  const sessions = await db
    .collection('deviceSessions')
    .find({ email: { $in: list } }, { projection: { email: 1, ip: 1, lastActive: 1 } })
    .sort({ lastActive: -1 })
    .toArray();

  for (const session of sessions) {
    const em = String(session.email || '').toLowerCase().trim();
    const ip = normalizeIp(session.ip);
    if (em && !map.has(em) && isUsablePlayerIp(ip)) {
      map.set(em, ip);
    }
  }
  return map;
}

export function mergeSessionIpIntoUser(user, sessionIpMap) {
  if (!user || !(sessionIpMap instanceof Map)) return user;
  if (isUsablePlayerIp(effectiveLoginIp(user))) return user;
  const em = String(user.email || '').toLowerCase().trim();
  const fromSession = sessionIpMap.get(em);
  if (!fromSession) return user;
  return { ...user, lastLoginIp: fromSession };
}

export async function enrichAdminPlayerUsers(db, usersCollection, users, query = {}) {
  const emails = users.map((u) => u.email).filter(Boolean);
  const sessionIpMap = await buildLatestSessionIpMap(db, emails);

  const mergedUsers = users.map((u) => mergeSessionIpIntoUser(u, sessionIpMap));
  const ipCounts = await countSharedIpsForUsers(usersCollection, mergedUsers, query);

  return mergedUsers.map((u) => {
    const withMeta = attachLoginMetaFields(u);
    const ip = withMeta.loginIp;
    if (withMeta.loginCountry && !u.lastLoginCountry && !u.registrationCountry && u.email) {
      usersCollection
        .updateOne(
          { email: String(u.email).toLowerCase().trim() },
          { $set: { lastLoginCountry: withMeta.loginCountry } }
        )
        .catch(() => {});
    }
    return {
      ...withMeta,
      sharedIpAccountCount: ip ? ipCounts[ip] || 1 : 0
    };
  });
}