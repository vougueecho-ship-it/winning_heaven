import { NextResponse } from 'next/server';
import { getDb } from '../../../../lib/mongodb';
import { healOrphanedDistributorPlayer } from '../../../../lib/orphanDistributorPlayer';
import { isDeviceBlocked, trackDeviceSession } from '../../../../lib/deviceBlock';
import { clearSessionRevoke } from '../../../../lib/sessionRevoke';
import { enrichSessionPayload } from '../../../../lib/sessionTokens';
import crypto from 'crypto';

function generateReferralCode() {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

export async function POST(req) {
  try {
    const { email, name, referredBy, distributorId, agentCode, campaign, deviceId, deviceFingerprint, hardwareFingerprint, isApp, appType, deviceModel } = await req.json();

    if (!email || !name) {
      return NextResponse.json(
        { success: false, message: 'Google account details missing.' },
        { status: 400 }
      );
    }

    const db = await getDb();
    const cleanEmail = email.toLowerCase().trim();
    const cleanDeviceId = deviceId ? String(deviceId).trim() : '';

    // Check device ban
    if (await isDeviceBlocked(db, cleanDeviceId, deviceFingerprint, hardwareFingerprint, cleanEmail)) {
      return NextResponse.json(
        { success: false, message: 'This device has been permanently blocked by Super Admin.' },
        { status: 403 }
      );
    }

    const usersCollection = db.collection('users');
    let matchedUser = await usersCollection.findOne({ email: cleanEmail });
    let isNewUser = false;

    if (matchedUser && matchedUser.isDeviceBlocked) {
      return NextResponse.json(
        { success: false, message: 'This device has been permanently blocked by Super Admin.' },
        { status: 403 }
      );
    }

    if (matchedUser && matchedUser.status === 'SUSPENDED') {
      return NextResponse.json(
        { success: false, message: 'Your account has been suspended. Please contact customer support.' },
        { status: 403 }
      );
    }

    // Strict Anti-Multi-Account check for Google authentication
    const settings = await db.collection('settings').findOne({ id: 'global_settings' });
    const enforceDeviceLimit = settings?.enforceDeviceLimit !== false; // Default true

    if (enforceDeviceLimit) {
      const forwarded = req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || '';
      const clientIp = forwarded.split(',')[0].trim();

      const deviceOrIpFilter = [
        cleanDeviceId ? { deviceId: cleanDeviceId } : null,
        clientIp ? { registrationIp: clientIp } : null
      ].filter(Boolean);

      if (deviceOrIpFilter.length > 0) {
        const existingDeviceUser = await usersCollection.findOne({
          $or: deviceOrIpFilter,
          email: { $ne: cleanEmail },
          role: 'user'
        });

        if (existingDeviceUser) {
          return NextResponse.json(
            { success: false, message: 'Strict Device Lock: Only 1 account is allowed per device. This device is linked to another account.' },
            { status: 400 }
          );
        }
      }
    }

    if (!matchedUser) {
      // Generate a unique referral code
      let referralCode = generateReferralCode();
      while (await usersCollection.findOne({ referralCode })) {
        referralCode = generateReferralCode();
      }

      // Resolve the referrer by referralCode and inherit distributorId/agentCode
      let resolvedReferrer = '';
      let inheritedDistributorId = '';
      let inheritedAgentCode = '';
      if (referredBy && referredBy !== 'null' && referredBy !== 'undefined') {
        const referrer = await usersCollection.findOne({ referralCode: referredBy.trim() });
        if (referrer) {
          resolvedReferrer = referrer.email;
          if (referrer.distributorId) {
            inheritedDistributorId = referrer.distributorId;
          }
          if (referrer.agentCode) {
            inheritedAgentCode = referrer.agentCode;
          }
        }
      }

      const forwarded = req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || '';
      const registrationIp = forwarded.split(',')[0].trim();

      let resolvedDistributorId = '';
      const rawDist =
        distributorId && distributorId !== 'null' && distributorId !== 'undefined'
          ? String(distributorId).trim()
          : String(inheritedDistributorId || '').trim();
      if (rawDist) {
        const distRow = await db.collection('distributors').findOne({ id: rawDist }, { projection: { id: 1 } });
        if (distRow) resolvedDistributorId = rawDist;
      }

      // Automatically register brand-new Google users
      matchedUser = {
        name: name.trim(),
        email: cleanEmail,
        password: 'OAuth-Google-Login',
        role: 'user',
        coins: 100,
        referralCode,
        referredBy: resolvedReferrer,
        distributorId: resolvedDistributorId,
        agentCode: (agentCode && agentCode !== 'null' && agentCode !== 'undefined') ? agentCode : (inheritedAgentCode || ''),
        campaign: campaign || 'organic',
        deviceId: cleanDeviceId || '',
        registrationIp: registrationIp || '',
        createdAt: new Date().toISOString()
      };
      const result = await usersCollection.insertOne(matchedUser);
      matchedUser._id = result.insertedId;
      isNewUser = true;
    } else if (!matchedUser.deviceId && cleanDeviceId) {
      // Backfill deviceId on login for existing users
      await usersCollection.updateOne(
        { _id: matchedUser._id },
        { $set: { deviceId: cleanDeviceId } }
      );
      matchedUser.deviceId = cleanDeviceId;
    }

    // Deleted distributor → player stays, but game accounts reset so they can re-request.
    if (!isNewUser) {
      matchedUser = await healOrphanedDistributorPlayer(db, matchedUser);
    }

    // Google sign-in is a fresh login. Drop stale delete/revoke flags so the
    // session check does not kick the player out a few seconds later.
    clearSessionRevoke(cleanEmail);
    db.collection('deletedUsers').deleteOne({ email: cleanEmail }).catch(() => {});

    const clientIp = (req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || '').split(',')[0].trim();
    const userAgent = req.headers.get('user-agent') || '';

    // Track active device session
    trackDeviceSession(db, {
      email: matchedUser.email,
      name: matchedUser.name,
      role: matchedUser.role,
      deviceId: cleanDeviceId,
      deviceFingerprint,
      hardwareFingerprint,
      userAgent,
      ip: clientIp,
      isApp,
      appType,
      deviceModel
    }).catch((e) => console.warn('trackDeviceSession on google auth:', e?.message || e));

    const user = await enrichSessionPayload(db, {
      name: matchedUser.name,
      email: matchedUser.email,
      role: matchedUser.role,
      coins: matchedUser.coins || 0,
      referralCode: matchedUser.referralCode || '',
      isSubscribed: matchedUser.isSubscribed || false,
      distributorId: matchedUser.distributorId || '',
      allowedGameIds: matchedUser.allowedGameIds || []
    });

    return NextResponse.json({
      success: true,
      message: isNewUser ? 'Google registration successful!' : 'Google login successful!',
      isNewUser,
      user
    });
  } catch (err) {
    console.error('Google Auth API Error:', err);
    return NextResponse.json(
      { success: false, message: 'Server error during Google authentication: ' + err.message },
      { status: 500 }
    );
  }
}
