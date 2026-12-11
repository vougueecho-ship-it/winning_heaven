import { getAdminCredentialRevision } from './adminEnv';

const SETTINGS_ID = 'global_settings';

/** Canonical staff epoch: env hash synced to Mongo (survives PM2/env quirks on read path). */
export async function getEffectiveStaffSessionEpoch(db) {
  const fromEnv = getAdminCredentialRevision();
  if (fromEnv) {
    await db.collection('settings').updateOne(
      { id: SETTINGS_ID },
      { $set: { staffSessionEpoch: fromEnv, staffSessionEpochAt: new Date().toISOString() } },
      { upsert: true }
    );
    return fromEnv;
  }
  const settings = await db.collection('settings').findOne(
    { id: SETTINGS_ID },
    { projection: { staffSessionEpoch: 1 } }
  );
  return String(settings?.staffSessionEpoch || '').trim();
}

export function isClientStaffEpochValid(credentialRevision, serverEpoch) {
  const epoch = String(serverEpoch || '').trim();
  if (!epoch) return true;
  const given = String(credentialRevision || '').trim();
  return Boolean(given && given === epoch);
}