'use client';

import { useEffect, useRef } from 'react';
import { getDevicePayload } from '../lib/deviceId';

const SESSION_KEYS = [
  'winning_heaven_admin_session',
  'winning_heaven_session',
  'winning_heaven_distributor_session',
  'winning_heaven_agent_session'
];

function clearAllSessions() {
  for (const key of SESSION_KEYS) {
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

function readCredentialRevisionForEmail(email) {
  const clean = String(email || '').toLowerCase().trim();
  if (!clean) return '';

  const pickRevision = (record) =>
    String(record?.credentialRevision || record?.staffSessionEpoch || '').trim();

  try {
    const adminRaw = localStorage.getItem('winning_heaven_admin_session');
    if (adminRaw && adminRaw !== 'active') {
      const admin = JSON.parse(adminRaw);
      if (String(admin?.email || '').toLowerCase().trim() === clean) {
        const rev = pickRevision(admin);
        if (rev) return rev;
      }
    }
  } catch {
    /* ignore */
  }

  try {
    const playerRaw = localStorage.getItem('winning_heaven_session');
    if (playerRaw && playerRaw !== 'null') {
      const player = JSON.parse(playerRaw);
      if (String(player?.email || '').toLowerCase().trim() === clean) {
        return pickRevision(player);
      }
    }
  } catch {
    /* ignore */
  }

  return '';
}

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
      clearAllSessions();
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
        const { deviceId, deviceFingerprint, hardwareFingerprint } = getDevicePayload();
        const credentialRevision = readCredentialRevisionForEmail(cleanEmail);
        const revisionQuery = credentialRevision
          ? `&credentialRevision=${encodeURIComponent(credentialRevision)}`
          : '';
        const res = await fetch(
          `/api/auth/session-status?email=${encodeURIComponent(cleanEmail)}&deviceId=${encodeURIComponent(deviceId)}&deviceFingerprint=${encodeURIComponent(deviceFingerprint)}&hardwareFingerprint=${encodeURIComponent(hardwareFingerprint || '')}${revisionQuery}`,
          { cache: 'no-store' }
        );
        const data = await res.json().catch(() => null);
        if (!data || data.success === false) return; // transient server error — stay logged in
        if (data.valid === false && data.reason === 'missing') {
          // Right after Google signup the account row can lag one poll. Don't kick on the first miss.
          missingStrikesRef.current += 1;
          if (missingStrikesRef.current < 3) return;
        } else {
          missingStrikesRef.current = 0;
        }
        if (data.valid === false) {
          forceLogout(data.reason || 'deleted');
        }
      } catch {
        /* network blip — ignore */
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
