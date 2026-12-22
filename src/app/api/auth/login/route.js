import { NextResponse } from 'next/server';
import { getDb } from '../../../../lib/mongodb';
import { healOrphanedDistributorPlayer } from '../../../../lib/orphanDistributorPlayer';
import { isDeviceBlocked, trackDeviceSession } from '../../../../lib/deviceBlock';
import {
  envAdminLoginConfigured,
  getAdminDisplayName,
  getAdminEmail,
  getAdminPassword
} from '../../../../lib/adminEnv';
import { enrichSessionPayload } from '../../../../lib/sessionTokens';
import {
  findAndVerifyUserPassword,
  upgradeUserPasswordHashIfNeeded
} from '../../../../lib/loginCredentials';
import {
  clientIpFromHeaders,
  countryCodeFromHeaders,
  lookupCountryFromIp
} from '../../../../lib/ipGeo';

export async function POST(req) {
  try {
    const { email, password, deviceId, deviceFingerprint, hardwareFingerprint, isApp, appType, deviceModel } = await req.json();

    if (!email || !password) {
      return NextResponse.json(
        { success: false, message: 'Email and password are required.' },
        { status: 400 }
      );
    }

    const inputEmail = email.toLowerCase().trim();
    const cleanDeviceId = deviceId ? String(deviceId).trim() : '';

    const envAdminEmail = getAdminEmail();
    const envAdminPassword = getAdminPassword();

    if (envAdminLoginConfigured()) {
      if (inputEmail === envAdminEmail) {
        if (password === envAdminPassword) {
          const dbForEpoch = await getDb();
          const user = await enrichSessionPayload(dbForEpoch, {
            name: getAdminDisplayName(),
            email: envAdminEmail,
            role: 'admin',
            coins: 0,
            referralCode: '',
            isSubscribed: false,
            distributorId: '',
            allowedGameIds: []
          });
          return NextResponse.json({
            success: true,
            message: 'Login successful!',
            user
          });
        }
        return NextResponse.json(
          { success: false, message: 'Incorrect email or password.' },
          { status: 401 }
        );
      }
    }

    const db = await getDb();

    // Device block check
    if (await isDeviceBlocked(db, cleanDeviceId, deviceFingerprint, hardwareFingerprint, inputEmail)) {
      return NextResponse.json(
        { success: false, message: 'This device has been permanently blocked by Super Admin.' },
        { status: 403 }
      );
    }

    const usersCollection = db.collection('users');

    const matchedUser = await findAndVerifyUserPassword(usersCollection, inputEmail, password);

    if (!matchedUser) {
      return NextResponse.json(
        { success: false, message: 'Incorrect email or password.' },
        { status: 401 }
      );
    }

    if (matchedUser.isDeviceBlocked) {
      return NextResponse.json(
        { success: false, message: 'This device has been permanently blocked by Super Admin.' },
        { status: 403 }
      );
    }

    if (matchedUser.status === 'SUSPENDED') {
      return NextResponse.json(
        { success: false, message: 'Your account has been suspended. Please contact customer support.' },
        { status: 403 }
      );
    }

    // Anti-Multi-Account check for player logins: Block if device is bound to another player account
    if (matchedUser.role === 'user' && cleanDeviceId) {
      const settings = await db.collection('settings').findOne({ id: 'global_settings' });
      const enforceDeviceLimit = settings?.enforceDeviceLimit !== false; // Default true

      if (enforceDeviceLimit) {
        const existingDeviceUser = await usersCollection.findOne({
          deviceId: cleanDeviceId,
          email: { $ne: inputEmail },
          role: 'user'
        });

        if (existingDeviceUser) {
          return NextResponse.json(
            { success: false, message: 'Strict Device Lock: Only 1 account is allowed per device. This device is already linked to another account.' },
            { status: 400 }
          );
        }
      }

    }

    await upgradeUserPasswordHashIfNeeded(usersCollection, matchedUser, password);

    // Deleted distributor → player stays, but game accounts reset so they can re-request.
    const user = await healOrphanedDistributorPlayer(db, matchedUser);

    const clientIp = clientIpFromHeaders(req.headers);
    const loginCountry =
      countryCodeFromHeaders(req.headers) || lookupCountryFromIp(clientIp) || '';
    const loginTouch = {
      lastLoginIp: clientIp,
      lastLoginAt: new Date().toISOString(),
      ...(loginCountry ? { lastLoginCountry: loginCountry } : {})
    };
    if (matchedUser.role === 'user' && cleanDeviceId) {
      loginTouch.deviceId = cleanDeviceId;
    }
    if (!loginCountry && clientIp) {
      const resolved = lookupCountryFromIp(clientIp);
      if (resolved) loginTouch.lastLoginCountry = resolved;
    }
    await usersCollection.updateOne({ _id: user._id }, { $set: loginTouch });
    const userAgent = req.headers.get('user-agent') || '';

    // Track active device session
    trackDeviceSession(db, {
      email: user.email,
      name: user.name,
      role: user.role,
      deviceId: cleanDeviceId,
      deviceFingerprint,
      hardwareFingerprint,
      userAgent,
      ip: clientIp,
      isApp,
      appType,
      deviceModel
    }).catch((e) => console.warn('trackDeviceSession on login:', e?.message || e));

    const userPayload = await enrichSessionPayload(db, {
      name: user.name,
      email: user.email,
      role: user.role,
      coins: user.coins || 0,
      referralCode: user.referralCode || '',
      isSubscribed: user.isSubscribed || false,
      distributorId: user.distributorId || '',
      allowedGameIds: user.allowedGameIds || []
    });

    return NextResponse.json({
      success: true,
      message: 'Login successful!',
      user: userPayload
    });
  } catch (err) {
    console.error('Login API Error:', err);
    return NextResponse.json(
      { success: false, message: 'Server error during login: ' + err.message },
      { status: 500 }
    );
  }
}
