'use client';

import { useEffect, useRef } from 'react';
import { getDevicePayload } from '../lib/deviceId';
import {
  clearAllStaffSessions,
  readCredentialRevisionForEmail,
  readActiveSessionRecord,
  readStaffRoleForEmail,
  userHasStaffPortalRoleClient,
  validateStaffEpochForEmail
} from '../lib/staffSessionClient';

/**
 * While logged in, poll session-status. If the account was deleted (or revoked),
 * wipe local sessions and hard-redirect to login — even if they never clicked Logout.
 */
export default function useSessionGuard(email, { redirectTo = '/login', intervalMs = 2500 } = {}) {
  const redirectingRef = useRef(false);
  const missingStrikesRef = useRef(0);

  useEffect(() => {
    const cleanEmail = String(email || '').toLowerCase().trim();
    if (!cleanEmail) return undefined;

    let cancelled = false;
    let timer = null;

    const forceLogout = (reason) => {
      if (cancelled || redirectingRef.current) return;
      redirectingRef.current = true;
      clearAllStaffSessions();
      try {
        window.dispatchEvent(new Event('winning-heaven-session-revoked'));
      } catch {
        /* ignore */
      }
      const q = reason ? `?reason=${encodeURIComponent(reason)}` : '';
      window.location.replace(`${redirectTo}${q}`);
    };

    const check = async () => {
      if (cancelled || redirectingRef.current) return;
      try {
        const staffRole = readStaffRoleForEmail(cleanEmail);
        if (userHasStaffPortalRoleClient(staffRole)) {
          const epochOk = await validateStaffEpochForEmail(cleanEmail);
          if (!epochOk) {
            forceLogout('credentials_changed');
            return;
          }
        }

        const { deviceId, deviceFingerprint, hardwareFingerprint } = getDevicePayload();
        const credentialRevision = readCredentialRevisionForEmail(cleanEmail);
        const session = readActiveSessionRecord();
        const revisionQuery = credentialRevision
          ? `&credentialRevision=${encodeURIComponent(credentialRevision)}`
          : '';
        const tokenQuery =
          session?.staffToken && String(session.email || '').toLowerCase() === cleanEmail
            ? `&staffToken=${encodeURIComponent(session.staffToken)}&adminEmail=${encodeURIComponent(session.email)}`
            : '';
        const res = await fetch(
          `/api/auth/session-status?email=${encodeURIComponent(cleanEmail)}&deviceId=${encodeURIComponent(deviceId)}&deviceFingerprint=${encodeURIComponent(deviceFingerprint)}&hardwareFingerprint=${encodeURIComponent(hardwareFingerprint || '')}${revisionQuery}${tokenQuery}`,
          { cache: 'no-store' }
        );
        const data = await res.json().catch(() => null);
        if (!data || data.success === false) return;
        if (data.valid === false && data.reason === 'missing') {
          missingStrikesRef.current += 1;
          if (missingStrikesRef.current < 3) return;
        } else {
          missingStrikesRef.current = 0;
        }
        if (data.valid === false) {
          forceLogout(data.reason || 'deleted');
        }
      } catch {
        /* network blip */
      }
    };

    check();
    timer = window.setInterval(check, intervalMs);

    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [email, redirectTo, intervalMs]);
}