import { NextResponse } from 'next/server';
import { getDb } from '../../../../lib/mongodb';
import { isSessionRevoked, clearSessionRevoke } from '../../../../lib/sessionRevoke';
import {
  isEnvSuperAdminEmail,
  staffCredentialsChangedResponse,
  userHasStaffPortalRole
} from '../../../../lib/adminEnv';
import { isDeviceBlocked, trackDeviceSession } from '../../../../lib/deviceBlock';
import { getEffectiveStaffSessionEpoch, isClientStaffEpochValid } from '../../../../lib/staffSessionEpoch';

/**
 * Lightweight live-session check. Clients poll this while logged in;
 * if the account was deleted/suspended/device blocked, they must clear local session.
 */
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const email = String(searchParams.get('email') || '').toLowerCase().trim();
    const deviceId = searchParams.get('deviceId');
    const deviceFingerprint = searchParams.get('deviceFingerprint');
    const hardwareFingerprint = searchParams.get('hardwareFingerprint');
    const credentialRevision = searchParams.get('credentialRevision') || '';

    if (!email) {
      return NextResponse.json({ success: false, valid: false, message: 'Email required.' }, { status: 400 });
    }

    const db = await getDb();
    const staffSessionEpoch = await getEffectiveStaffSessionEpoch(db);

    const staffEpochInvalid = (role) =>
      userHasStaffPortalRole(role) && !isClientStaffEpochValid(credentialRevision, staffSessionEpoch);

    // Check permanent device ban
    if (await isDeviceBlocked(db, deviceId, deviceFingerprint, hardwareFingerprint, email)) {
      return NextResponse.json({
        success: true,
        valid: false,
        reason: 'device_blocked',
        message: 'This device has been permanently blocked by Super Admin.'
      });
    }

    // Env super admin: not in DB; session must carry credential revision from last login.
    if (isEnvSuperAdminEmail(email)) {
      if (!isClientStaffEpochValid(credentialRevision, staffSessionEpoch)) {
        return NextResponse.json(staffCredentialsChangedResponse());
      }
      return NextResponse.json({ success: true, valid: true, role: 'admin' });
    }

    const user = await db.collection('users').findOne(
      { email },
      { projection: { email: 1, role: 1, status: 1, isDeviceBlocked: 1 } }
    );

    if (user) {
      if (user.isDeviceBlocked) {
        return NextResponse.json({
          success: true,
          valid: false,
          reason: 'device_blocked',
          message: 'This device has been permanently blocked by Super Admin.'
        });
      }

      if (String(user.status || '').toUpperCase() === 'SUSPENDED') {
        return NextResponse.json({ success: true, valid: false, reason: 'suspended' });
      }

      // A live account wins over a stale deleted/revoked flag left from an older signup.
      clearSessionRevoke(email);
      db.collection('deletedUsers').deleteOne({ email }).catch(() => {});

      const ip = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || '';
      const userAgent = req.headers.get('user-agent') || '';
      if (staffEpochInvalid(user.role)) {
        return NextResponse.json(staffCredentialsChangedResponse());
      }

      trackDeviceSession(db, {
        email: user.email,
        name: user.name,
        role: user.role,
        deviceId,
        deviceFingerprint,
        hardwareFingerprint,
        userAgent,
        ip
      }).catch(() => {});

      return NextResponse.json({ success: true, valid: true, role: user.role || 'user' });
    }

    if (isSessionRevoked(email)) {
      return NextResponse.json({
        success: true,
        valid: false,
        reason: 'revoked'
      });
    }

    const deleted = await db.collection('deletedUsers').findOne(
      { email },
      { projection: { email: 1 } }
    );
    if (deleted) {
      return NextResponse.json({ success: true, valid: false, reason: 'deleted' });
    }

    // Distributor owner accounts live in `distributors`, not `users`
    const distributor = await db.collection('distributors').findOne(
      { email },
      { projection: { email: 1, status: 1 } }
    );
    if (distributor) {
      if (String(distributor.status || '').toUpperCase() === 'SUSPENDED') {
        return NextResponse.json({ success: true, valid: false, reason: 'suspended' });
      }
      return NextResponse.json({ success: true, valid: true, role: 'distributor' });
    }

    // Affiliate / agent accounts live in `agents`
    const agent = await db.collection('agents').findOne(
      { email },
      { projection: { email: 1, status: 1 } }
    );
    if (agent) {
      if (String(agent.status || '').toUpperCase() === 'SUSPENDED') {
        return NextResponse.json({ success: true, valid: false, reason: 'suspended' });
      }
      return NextResponse.json({ success: true, valid: true, role: 'agent' });
    }

    return NextResponse.json({ success: true, valid: false, reason: 'missing' });
  } catch (err) {
    console.error('Session status API Error:', err);
    // Fail open on transient errors so a DB blip does not mass-logout staff
    return NextResponse.json({ success: false, valid: true, message: 'Server error: ' + err.message }, { status: 500 });
  }
}
