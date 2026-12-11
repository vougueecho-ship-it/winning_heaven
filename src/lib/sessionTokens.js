import { getEffectiveStaffSessionEpoch } from './staffSessionEpoch';
import { issueSessionTokenForIdentity } from './staffApiAuth';

/** Attach signed API token + epoch to any login/session payload. */
export async function enrichSessionPayload(db, payload) {
  const email = String(payload.email || '').toLowerCase().trim();
  const role = payload.role || 'user';
  if (!email) return payload;

  const credentialRevision = await getEffectiveStaffSessionEpoch(db);
  const staffToken = issueSessionTokenForIdentity(email, role, credentialRevision);

  return {
    ...payload,
    credentialRevision,
    staffToken
  };
}