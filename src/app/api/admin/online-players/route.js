import { NextResponse } from 'next/server';
import { getDb } from '../../../../lib/mongodb';
import { STAFF_ROLE_SET } from '../../../../lib/apiStaffAuth';
import {
  authFailureResponse,
  readStaffAuthFromSearchParams,
  requireStaffPortalAccess
} from '../../../../lib/staffApiAuth';

/** Player considered online if heartbeat within this window (session-status polls ~2.5s). */
const ONLINE_MS = 90 * 1000;

function normalizeRole(role) {
  return String(role || 'user').toLowerCase().trim();
}

function isPlayerRole(role) {
  const r = normalizeRole(role);
  if (!r || r === 'user' || r === 'player') return true;
  return !STAFF_ROLE_SET.has(r);
}

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const adminDistributorId = searchParams.get('adminDistributorId') || '';
    const auth = readStaffAuthFromSearchParams(searchParams);

    const db = await getDb();
    const access = await requireStaffPortalAccess(db, auth);
    if (!access.ok) return authFailureResponse(access);
    const onlineSince = new Date(Date.now() - ONLINE_MS);

    const sessions = await db
      .collection('deviceSessions')
      .find({
        lastActive: { $gte: onlineSince },
        status: { $ne: 'PERMANENTLY_BLOCKED' }
      })
      .project({
        email: 1,
        name: 1,
        role: 1,
        lastActive: 1,
        deviceName: 1,
        browser: 1,
        os: 1,
        isApp: 1
      })
      .sort({ lastActive: -1 })
      .limit(400)
      .toArray();

    const byEmail = new Map();
    for (const s of sessions) {
      const email = String(s.email || '').toLowerCase().trim();
      if (!email) continue;
      if (!isPlayerRole(s.role)) continue;
      if (!byEmail.has(email)) byEmail.set(email, s);
    }

    let players = Array.from(byEmail.values());

    if (adminDistributorId) {
      const emails = players.map((p) => p.email).filter(Boolean);
      if (emails.length === 0) {
        return NextResponse.json({ success: true, onlineCount: 0, players: [] });
      }
      const scoped = await db
        .collection('users')
        .find(
          { email: { $in: emails }, distributorId: adminDistributorId },
          { projection: { email: 1 } }
        )
        .toArray();
      const allowed = new Set(scoped.map((u) => u.email?.toLowerCase()));
      players = players.filter((p) => allowed.has(p.email));
    }

    players.sort((a, b) => new Date(b.lastActive).getTime() - new Date(a.lastActive).getTime());

    const payload = players.map((p) => ({
      email: p.email,
      name: p.name || p.email.split('@')[0],
      lastActive: p.lastActive instanceof Date ? p.lastActive.toISOString() : p.lastActive,
      deviceName: p.deviceName || '',
      browser: p.browser || '',
      os: p.os || '',
      isApp: Boolean(p.isApp)
    }));

    return NextResponse.json({
      success: true,
      onlineCount: payload.length,
      players: payload,
      onlineWindowSeconds: ONLINE_MS / 1000
    });
  } catch (err) {
    console.error('Online players API error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}