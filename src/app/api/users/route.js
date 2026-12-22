import { NextResponse } from 'next/server';
import { getDb } from '../../../lib/mongodb';
import { cache } from '../../../lib/cache';
import { isCoinsAdminRole } from '../../../lib/staffGameAccess';
import { purgeAccountAccess } from '../../../lib/sessionRevoke';
import { notifyUserAsync } from '../../../lib/userAlertService';
import {
  authFailureResponse,
  mergeStaffAuth,
  readStaffAuthFromBody,
  readStaffAuthFromSearchParams,
  requireStaffOrSelfAccess,
  requireStaffPortalAccess,
  requireStaffPortalOrDistributor
} from '../../../lib/staffApiAuth';
import { hashPassword } from '../../../lib/passwordAuth';
import {
  attachLoginMetaFields,
  countSharedIpsForUsers,
  findDuplicateLoginIps
} from '../../../lib/ipGeo';

// GET users (Admin listing, or referrals query)
export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const referredBy = searchParams.get('referredBy');
    const adminRole = searchParams.get('adminRole') || '';
    const search = searchParams.get('search') || '';
    const page = parseInt(searchParams.get('page') || '1', 10);
    const limit = parseInt(searchParams.get('limit') || '25', 10);

    const auth = readStaffAuthFromSearchParams(searchParams);
    const db = await getDb();
    const usersCollection = db.collection('users');

    if (referredBy) {
      const emailLower = referredBy.toLowerCase().trim();
      const refAccess = await requireStaffOrSelfAccess(db, auth, emailLower);
      if (!refAccess.ok) return authFailureResponse(refAccess);

      const refCodeParam = (searchParams.get('referralCode') || '').trim();

      const matchCriteria = [
        { referredBy: emailLower },
        { referredBy: referredBy.trim() }
      ];

      if (refCodeParam) {
        matchCriteria.push({ referredBy: refCodeParam });
      }

      // Also look up referrer's user doc to match their referral code if stored directly
      const referrerUser = await usersCollection.findOne(
        { email: emailLower },
        { projection: { referralCode: 1 } }
      );
      if (referrerUser?.referralCode) {
        matchCriteria.push({ referredBy: referrerUser.referralCode.trim() });
      }

      const referrals = await usersCollection
        .find({ $or: matchCriteria }, { projection: { name: 1, email: 1, createdAt: 1, status: 1 } })
        .sort({ createdAt: -1 })
        .toArray();

      return NextResponse.json({ success: true, referrals });
    }

    const access = await requireStaffPortalAccess(db, auth);
    if (!access.ok) return authFailureResponse(access);

    const segment = searchParams.get('segment');

    // Prepare search query
    let query = {};

    const adminDistributorId = searchParams.get('adminDistributorId');
    // The super-admin Player Accounts tab passes this to also surface Type B
    // distributor players (so they can be seen/kept even if the distributor is
    // later deleted). Other callers (promo targeting, etc.) omit it and keep the
    // original Type B exclusion, so nothing else changes.
    const includeDistributorPlayers = searchParams.get('includeDistributorPlayers') === '1';

    if (adminDistributorId) {
      query.distributorId = adminDistributorId;
      query.role = 'user';
    } else if (segment !== 'staff' && !includeDistributorPlayers) {
      const hqPlayersOnly = {
        $or: [
          { distributorId: { $exists: false } },
          { distributorId: null },
          { distributorId: '' }
        ]
      };
      if (Object.keys(query).length > 0) {
        query = { $and: [query, hqPlayersOnly] };
      } else {
        Object.assign(query, hqPlayersOnly);
      }
    }
    if (segment === 'subscribed') {
      query.isSubscribed = true;
    } else if (segment === 'unsubscribed') {
      query.isSubscribed = { $ne: true };
    } else if (segment === 'staff') {
      query.role = { $nin: ['user', '', null] };
    } else if (segment === 'active') {
      const activeEmails = await db.collection('transactions').distinct('userEmail', {
        type: 'DEPOSIT',
        status: 'SUCCESS'
      });
      let emails = activeEmails.map((e) => e.toLowerCase().trim()).filter(Boolean);
      if (adminDistributorId) {
        const distEmails = await usersCollection
          .find({ distributorId: adminDistributorId, role: 'user' })
          .project({ email: 1 })
          .toArray();
        const allowed = new Set(distEmails.map((u) => (u.email || '').toLowerCase().trim()));
        emails = emails.filter((e) => allowed.has(e));
      }
      query.email = { $in: emails };
    }

    if (search) {
      const cleanSearch = search.trim();
      const searchParts = [
        { name: { $regex: cleanSearch, $options: 'i' } },
        { email: { $regex: cleanSearch, $options: 'i' } }
      ];
      if (/^[\d.a-f:]+$/i.test(cleanSearch) && cleanSearch.length >= 7) {
        searchParts.push({ lastLoginIp: cleanSearch }, { registrationIp: cleanSearch });
      }
      const searchCriteria = { $or: searchParts };
      if (Object.keys(query).length > 0) {
        query = { $and: [query, searchCriteria] };
      } else {
        query = searchCriteria;
      }
    }

    const loginIp = (searchParams.get('loginIp') || '').trim();
    if (loginIp) {
      const ipClause = {
        $or: [{ lastLoginIp: loginIp }, { registrationIp: loginIp }]
      };
      query = Object.keys(query).length ? { $and: [query, ipClause] } : ipClause;
    }

    const sharedIpOnly = searchParams.get('sharedIpOnly') === '1';
    if (sharedIpOnly) {
      const dupIps = await findDuplicateLoginIps(usersCollection, query);
      if (!dupIps.length) {
        return NextResponse.json({
          success: true,
          users: [],
          totalUsers: 0,
          totalPages: 0,
          currentPage: page
        });
      }
      const sharedClause = {
        $or: [{ lastLoginIp: { $in: dupIps } }, { registrationIp: { $in: dupIps } }]
      };
      query = Object.keys(query).length ? { $and: [query, sharedClause] } : sharedClause;
    }

    const totalUsers = await usersCollection.countDocuments(query);
    const skip = (page - 1) * limit;

    // Fetch paginated users (excluding password fields for security)
    const users = await usersCollection.find(query, { projection: { password: 0 } })
      .sort({ name: 1 })
      .skip(skip)
      .limit(limit)
      .toArray();

    const ipCounts = await countSharedIpsForUsers(usersCollection, users, query);
    const usersWithMeta = users.map((u) => {
      const withMeta = attachLoginMetaFields(u);
      const ip = withMeta.loginIp;
      return {
        ...withMeta,
        sharedIpAccountCount: ip ? ipCounts[ip] || 1 : 0
      };
    });

    return NextResponse.json({
      success: true,
      users: usersWithMeta,
      totalUsers,
      totalPages: Math.ceil(totalUsers / limit),
      currentPage: page
    });
  } catch (err) {
    console.error('Fetch Users API Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}

// PUT update user details (Admin adjustment of coins or role modifications)
export async function PUT(req) {
  try {
    const body = await req.json();
    const { email, coins, role, name, password, status, allowedGameIds, deviceId, adminDistributorId = '' } = body;

    if (!email) {
      return NextResponse.json({ success: false, message: 'User email is required.' }, { status: 400 });
    }

    const cleanEmail = email.toLowerCase().trim();
    const db = await getDb();
    const auth = readStaffAuthFromBody(body);
    const distScope = String(adminDistributorId || auth.adminDistributorId || '').trim();
    const access = distScope
      ? await requireStaffPortalOrDistributor(db, auth, distScope)
      : await requireStaffPortalAccess(db, auth);
    if (!access.ok) return authFailureResponse(access);

    const usersCollection = db.collection('users');

    const currentUser = await usersCollection.findOne({ email: cleanEmail });
    if (!currentUser) {
      return NextResponse.json({ success: false, message: 'User not found.' }, { status: 404 });
    }

    if (adminDistributorId) {
      if ((currentUser.distributorId || '') !== String(adminDistributorId)) {
        return NextResponse.json(
          { success: false, message: 'This player does not belong to your distributor panel.' },
          { status: 403 }
        );
      }
      if (role !== undefined && role !== 'user') {
        return NextResponse.json({ success: false, message: 'Cannot change staff roles from distributor panel.' }, { status: 403 });
      }
    }

    const updateFields = {};
    let balanceChanged = false;
    const oldBalance = parseFloat(currentUser.coins || 0);
    let newBalance = oldBalance;

    if (coins !== undefined) {
      newBalance = parseFloat(coins);
      updateFields.coins = newBalance;
      balanceChanged = (newBalance !== oldBalance);
    }
    if (role !== undefined) {
      updateFields.role = role;
    }
    if (name !== undefined) {
      updateFields.name = name;
    }
    if (password !== undefined) {
      updateFields.password = hashPassword(password);
    }
    if (status !== undefined) {
      updateFields.status = status;
    }
    const unsetFields = {};
    if (deviceId !== undefined) {
      if (deviceId) {
        updateFields.deviceId = String(deviceId).trim();
      } else {
        unsetFields.deviceId = '';
        unsetFields.deviceFingerprint = '';
        unsetFields.hardwareFingerprint = '';
        unsetFields.registrationIp = '';
        unsetFields.registrationUserAgent = '';
        // Also delete sessions for this email
        await db.collection('deviceSessions').deleteMany({ email: cleanEmail }).catch(() => {});
      }
    }
    if (allowedGameIds !== undefined) {
      const roleToCheck = role !== undefined ? role : currentUser.role;
      if (isCoinsAdminRole(roleToCheck)) {
        const { validateAllowedGameIds } = await import('../../../lib/staffGameAccess');
        const validation = await validateAllowedGameIds(db, allowedGameIds, currentUser.distributorId || '');
        if (!validation.valid) {
          return NextResponse.json({ success: false, message: validation.message }, { status: 400 });
        }
        updateFields.allowedGameIds = validation.allowedGameIds;
      } else {
        updateFields.allowedGameIds = [];
      }
    }

    const updateDoc = {};
    if (Object.keys(updateFields).length > 0) {
      updateDoc.$set = updateFields;
    }
    if (Object.keys(unsetFields).length > 0) {
      updateDoc.$unset = unsetFields;
    }

    let result = null;
    if (Object.keys(updateDoc).length > 0) {
      result = await usersCollection.updateOne(
        { email: cleanEmail },
        updateDoc
      );
    }

    if (balanceChanged) {
      const diff = newBalance - oldBalance;
      const amountVal = Math.abs(diff);
      const diffText = diff > 0 ? `Credit of $${amountVal.toFixed(2)}` : `Debit of $${amountVal.toFixed(2)}`;
      
      const transactionsCollection = db.collection('transactions');
      const auditTx = {
        id: (Date.now() + Math.floor(Math.random() * 100)).toString(),
        userEmail: cleanEmail,
        date: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        status: 'SUCCESS',
        type: 'BONUS',
        amount: amountVal,
        gateway: 'Admin Adjustment',
        gameTitle: 'Lobby',
        note: `Admin adjusted balance: ${diffText} (Previous: $${oldBalance.toFixed(2)}, New: $${newBalance.toFixed(2)})`
      };
      await transactionsCollection.insertOne(auditTx);

      notifyUserAsync(db, {
        userEmail: cleanEmail,
        title: 'Wallet Balance Adjusted 💰',
        message: `Your account balance was adjusted by administration (${diffText}). New balance: $${newBalance.toFixed(2)}.`,
        type: 'balance_adjusted',
        url: '/lobby',
        details: [
          { label: 'Adjustment', value: diffText },
          { label: 'Previous Balance', value: `$${oldBalance.toFixed(2)}` },
          { label: 'New Balance', value: `$${newBalance.toFixed(2)}` },
          { label: 'Status', value: 'Updated' }
        ],
        actionButton: { text: 'CHECK BALANCE', url: '/lobby' }
      });
    }

    if (password !== undefined) {
      notifyUserAsync(db, {
        userEmail: cleanEmail,
        title: 'Account Password Updated 🔒',
        message: `Your account password has been updated by administration.`,
        type: 'password_reset',
        url: '/login',
        details: [
          { label: 'Email', value: cleanEmail },
          { label: 'New Password', value: password }
        ],
        actionButton: { text: 'LOG IN', url: '/login' }
      });
    }

    // Invalidate stats cache since coin/user edits could influence calculations
    cache.del('admin_stats');

    return NextResponse.json({ success: true, message: 'User details updated successfully!' });
  } catch (err) {
    console.error('Update User API Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}

// DELETE a user account (Admin action) — also force-logs out any live session
export async function DELETE(req) {
  try {
    const { searchParams } = new URL(req.url);
    const email = searchParams.get('email');

    if (!email) {
      return NextResponse.json({ success: false, message: 'User email parameter is required.' }, { status: 400 });
    }

    const db = await getDb();
    const auth = mergeStaffAuth(searchParams, null);
    const access = await requireStaffPortalAccess(db, auth);
    if (!access.ok) return authFailureResponse(access);

    const usersCollection = db.collection('users');
    const cleanEmail = email.toLowerCase().trim();

    const userDoc = await usersCollection.findOne({ email: cleanEmail });
    if (userDoc) {
      await usersCollection.deleteOne({ email: cleanEmail });
    }

    // HQ/admin delete: keep gameAccounts so Undo restores the player's previous games.
    // (Distributor-panel deletes wipe games separately — see distributors/players DELETE.)
    await purgeAccountAccess(db, cleanEmail, userDoc, {
      deletedBy: 'admin',
      wipeGameAccess: false
    });

    cache.del('admin_stats');

    return NextResponse.json({ success: true, message: 'User account deleted successfully.' });
  } catch (err) {
    console.error('Delete User API Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}

