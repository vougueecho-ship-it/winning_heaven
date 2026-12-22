import { NextResponse } from 'next/server';
import { getDb } from '../../../lib/mongodb';
import { cache } from '../../../lib/cache';
import { notifyStaffAndDistributorAsync } from '../../../lib/pushNotifications';
import { notifyUserAsync } from '../../../lib/userAlertService';
import { publishAdminEvent } from '../../../lib/adminEvents';
import { toPublicAdminPortalPath } from '../../../lib/adminPortalPath';
import { hqSupportListMatch, resolveSupportDistributor } from '../../../lib/supportDistributor';
import { emailsBelongingToDistributors } from '../../../lib/resolvePlayerDistributor';
import { isDeviceBlocked, trackDeviceSession } from '../../../lib/deviceBlock';
import { attachLoginMetaFields } from '../../../lib/ipGeo';
import { buildLatestSessionIpMap, mergeSessionIpIntoUser, normalizeIp } from '../../../lib/playerLoginGeo';
import {
  authFailureResponse,
  mergeStaffAuth,
  readStaffAuthFromBody,
  readStaffAuthFromSearchParams,
  requireStaffOrSelfAccess,
  requireStaffPortalAccess
} from '../../../lib/staffApiAuth';
// GET support chat messages
export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const email = searchParams.get('email');
    const attachmentId = searchParams.get('attachmentId');
    const page = parseInt(searchParams.get('page') || '1', 10);
    const limit = parseInt(searchParams.get('limit') || '50', 10);

    const db = await getDb();
    const supportCollection = db.collection('supportMessages');

    const auth = readStaffAuthFromSearchParams(searchParams);

    // Lazy image load — keeps chat thread JSON tiny (base64 proofs stay in DB).
    if (attachmentId) {
      const msg = await supportCollection.findOne(
        { id: String(attachmentId) },
        { projection: { attachment: 1, userEmail: 1 } }
      );
      if (!msg) {
        return new NextResponse('Not found', { status: 404 });
      }
      const ownerEmail = String(msg.userEmail || '').toLowerCase().trim();
      const attachAccess = await requireStaffOrSelfAccess(db, auth, ownerEmail);
      if (!attachAccess.ok) {
        return new NextResponse('Forbidden', { status: 403 });
      }
      const dataUrl = typeof msg?.attachment === 'string' ? msg.attachment : '';
      if (!dataUrl) {
        return new NextResponse('Not found', { status: 404 });
      }
      const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        return new NextResponse(Buffer.from(match[2], 'base64'), {
          headers: {
            'Content-Type': match[1] || 'image/jpeg',
            'Cache-Control': 'private, max-age=3600'
          }
        });
      }
      return new NextResponse('Unsupported attachment', { status: 415 });
    }

    const adminDistributorId = searchParams.get('adminDistributorId');

    let baseQuery = {};
    if (adminDistributorId) {
      baseQuery.distributorId = adminDistributorId;
    } else if (!email) {
      // HQ inbox: only platform players (no distributor office on account)
      baseQuery = hqSupportListMatch();
    }

    if (email) {
      // Return conversation history for a specific player (text first — no inline base64)
      const emailKey = email.toLowerCase().trim();
      // Default window is the MOST RECENT messages. Older chats with 50+ messages
      // used to load only the oldest page — so new admin replies appeared then
      // vanished on refresh because they were outside that window.
      const threadLimit = Math.min(Math.max(limit, 1), 200);

      // Distributor may open a chat even if the player never messaged yet
      if (adminDistributorId) {
        const owner = await db.collection('users').findOne(
          { email: emailKey },
          { projection: { email: 1, name: 1, distributorId: 1, role: 1 } }
        );
        if (!owner || owner.distributorId !== adminDistributorId || (owner.role && owner.role !== 'user')) {
          return NextResponse.json({
            success: false,
            message: 'Player not found under your distributor account.',
            messages: [],
            playerName: ''
          }, { status: 404 });
        }
      }

      // Exclude huge attachment payloads so chat opens instantly (images load via attachmentId).
      // Newest-first fetch, then reverse so UI still renders oldest → newest.
      const newestFirst = await supportCollection
        .find({ userEmail: emailKey })
        .project({
          _id: 0,
          id: 1,
          userEmail: 1,
          userName: 1,
          message: 1,
          senderType: 1,
          senderEmail: 1,
          read: 1,
          timestamp: 1,
          distributorId: 1,
          distributorType: 1,
          hasAttachment: 1,
          replyTo: 1,
          isEdited: 1,
          editedAt: 1,
          reactions: 1,
          deletedFor: 1,
          deletedForEveryone: 1
        })
        .sort({ timestamp: -1 })
        .skip(Math.max(0, (page - 1) * threadLimit))
        .limit(threadLimit)
        .toArray();
      const messages = newestFirst.reverse();

      const threadAccess = await requireStaffOrSelfAccess(db, auth, emailKey);
      if (!threadAccess.ok) return authFailureResponse(threadAccess);
      const viewerRole = (searchParams.get('viewerRole') || searchParams.get('role') || '').toLowerCase().trim();
      const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || '';

      // Check device block status specifically for the player (emailKey)
      const [deviceSession, latestDeviceMsg, targetUserDoc] = await Promise.all([
        db.collection('deviceSessions').findOne({ email: emailKey }, { sort: { lastActive: -1 } }),
        supportCollection.findOne(
          { userEmail: emailKey, senderType: 'player', $or: [{ deviceId: { $exists: true, $ne: '' } }, { ip: { $exists: true, $ne: '' } }] },
          { sort: { timestamp: -1 } }
        ),
        db.collection('users').findOne(
          { email: emailKey },
          {
            projection: {
              name: 1,
              role: 1,
              deviceId: 1,
              deviceFingerprint: 1,
              hardwareFingerprint: 1,
              lastLoginIp: 1,
              registrationIp: 1,
              lastLoginCountry: 1,
              registrationCountry: 1,
              userAgent: 1,
              isDeviceBlocked: 1,
              deviceBlockedAt: 1,
              deviceBlockReason: 1,
              status: 1
            }
          }
        )
      ]);

      const playerDevId = deviceSession?.deviceId || targetUserDoc?.deviceId || latestDeviceMsg?.deviceId || '';
      const playerFp = deviceSession?.deviceFingerprint || targetUserDoc?.deviceFingerprint || latestDeviceMsg?.deviceFingerprint || '';
      const playerHfp = deviceSession?.hardwareFingerprint || targetUserDoc?.hardwareFingerprint || latestDeviceMsg?.hardwareFingerprint || '';

      const playerBlockConditions = [{ email: emailKey }];
      if (playerDevId) playerBlockConditions.push({ deviceId: playerDevId });
      if (playerFp) playerBlockConditions.push({ deviceFingerprint: playerFp });
      if (playerHfp) playerBlockConditions.push({ hardwareFingerprint: playerHfp });

      // NEVER check request clientIp if viewer is an admin, because clientIp is the admin's IP!
      // Only check clientIp if a player is querying their own chat.
      if (viewerRole !== 'admin' && clientIp && clientIp !== '127.0.0.1' && clientIp !== '::1') {
        playerBlockConditions.push({ ip: clientIp });
      }

      const blockedDeviceDoc = await db.collection('blockedDevices').findOne({
        $or: playerBlockConditions
      });

      const isChatBlocked = Boolean(blockedDeviceDoc || targetUserDoc?.isDeviceBlocked || targetUserDoc?.status === 'blocked');

      // If a player is polling their own chat and they are blocked, reject with 403
      if (viewerRole === 'player' && isChatBlocked) {
        return NextResponse.json({
          success: false,
          isBlocked: true,
          message: 'Your account and device have been permanently blocked from customer support.',
          messages: []
        }, { status: 403 });
      }

      const isGuest =
        emailKey.includes('@winningheavenguest.com') || emailKey.startsWith('guest_');
      let playerName = isGuest ? 'Guest' : (targetUserDoc?.name || '').trim();
      if (!isGuest && !playerName) {
        const fromMsg = [...messages].reverse().find((m) => {
          const raw = String(m.userName || '').trim();
          return raw && !/^support\s*agent$/i.test(raw) && !/^player$/i.test(raw);
        });
        const raw = String(fromMsg?.userName || '').trim();
        playerName = raw
          ? (/^guest(\s*#?\d+)?$/i.test(raw) ? 'Guest' : raw)
          : emailKey.split('@')[0] || 'Guest';
      }

      // Filter out messages deleted for current viewer, and format deleted-for-everyone messages
      const leanMessages = messages
        .filter((m) => {
          if (m.deletedFor && Array.isArray(m.deletedFor)) {
            const deletedList = m.deletedFor.map((x) => String(x || '').toLowerCase().trim());
            if (viewerEmail && deletedList.includes(viewerEmail)) return false;
            if (viewerRole === 'admin' && (deletedList.includes('admin') || (viewerEmail && deletedList.includes(viewerEmail)))) return false;
            if (viewerRole === 'player' && (deletedList.includes(emailKey) || (viewerEmail && deletedList.includes(viewerEmail)))) return false;
          }
          return true;
        })
        .map((m) => {
          const isDeletedAll = m.deletedForEveryone === true;
          const showAttachment = !isDeletedAll && (m.hasAttachment === true || (m.hasAttachment !== false && typeof m.attachment === 'string' && m.attachment.length > 50));
          return {
            ...m,
            playerName,
            message: isDeletedAll ? '🚫 This message was deleted' : m.message,
            deletedForEveryone: isDeletedAll,
            attachment: showAttachment
              ? `/api/support?attachmentId=${encodeURIComponent(m.id)}`
              : ''
          };
        });

      const effectiveDeviceId = deviceSession?.deviceId || targetUserDoc?.deviceId || latestDeviceMsg?.deviceId || '';
      const effectiveFingerprint = deviceSession?.deviceFingerprint || targetUserDoc?.deviceFingerprint || latestDeviceMsg?.deviceFingerprint || '';
      const effectiveHardwareFp = deviceSession?.hardwareFingerprint || targetUserDoc?.hardwareFingerprint || latestDeviceMsg?.hardwareFingerprint || '';
      const effectiveIp = deviceSession?.ip || targetUserDoc?.lastLoginIp || targetUserDoc?.registrationIp || latestDeviceMsg?.ip || clientIp || '';
      const effectiveDeviceName = deviceSession?.deviceName || (targetUserDoc?.userAgent ? 'Mobile / PC' : 'Smartphone / PC');
      const effectiveOs = deviceSession?.os || '';
      const effectiveBrowser = deviceSession?.browser || '';

      const deviceInfo = {
        email: emailKey,
        deviceId: effectiveDeviceId,
        deviceFingerprint: effectiveFingerprint,
        hardwareFingerprint: effectiveHardwareFp,
        ip: effectiveIp,
        deviceName: effectiveDeviceName,
        os: effectiveOs,
        browser: effectiveBrowser,
        isBlocked: isChatBlocked,
        blockedAt: blockedDeviceDoc?.blockedAt || targetUserDoc?.deviceBlockedAt || null,
        blockReason: blockedDeviceDoc?.reason || targetUserDoc?.deviceBlockReason || ''
      };

      let userForGeo = targetUserDoc;
      if (userForGeo) {
        const sessionIp = normalizeIp(deviceSession?.ip);
        if (sessionIp && !userForGeo.lastLoginIp && !userForGeo.registrationIp) {
          userForGeo = { ...userForGeo, lastLoginIp: sessionIp };
        }
      }
      const playerGeo = userForGeo ? attachLoginMetaFields(userForGeo) : null;

      return NextResponse.json({
        success: true,
        messages: leanMessages,
        playerName,
        playerCountry: playerGeo?.loginCountry || '',
        playerCountryName: playerGeo?.loginCountryName || '',
        isBlocked: isChatBlocked,
        deviceInfo
      });
    }

    const listAccess = await requireStaffPortalAccess(db, auth);
    if (!listAccess.ok) return authFailureResponse(listAccess);

    // Admin / distributor conversation list — group by player so unread chats
    // are never dropped just because other threads filled a raw message limit.
    const skip = (page - 1) * limit;

    // Treat missing/empty distributorType as non-B (guest + normal players)
    let listMatch = hqSupportListMatch();
    if (adminDistributorId) {
      const playerEmails = await db
        .collection('users')
        .distinct('email', { distributorId: adminDistributorId, role: 'user' });
      const emailList = playerEmails.map((e) => String(e || '').toLowerCase().trim()).filter(Boolean);
      listMatch = {
        $or: [
          { distributorId: adminDistributorId },
          ...(emailList.length ? [{ userEmail: { $in: emailList } }] : [])
        ]
      };
    }

    const unreadMatch = {
      ...listMatch,
      senderType: 'player',
      read: false
    };

    const [grouped, unreadEmails, totalConversations] = await Promise.all([
      supportCollection
        .aggregate([
          { $match: listMatch },
          { $sort: { timestamp: -1 } },
          {
            $group: {
              _id: { $toLower: { $ifNull: ['$userEmail', ''] } },
              userEmail: { $first: '$userEmail' },
              userName: { $first: '$userName' },
              lastMessage: { $first: '$message' },
              // Prefer stored hasAttachment flag (set on write). Avoid $first:'$attachment'
              // which forces Mongo to load multi-MB base64 into the pipeline.
              lastAttachment: { $first: { $ifNull: ['$hasAttachment', false] } },
              timestamp: { $first: '$timestamp' },
              senderType: { $first: '$senderType' },
              unread: {
                $max: {
                  $cond: [
                    {
                      $and: [
                        { $eq: ['$senderType', 'player'] },
                        { $eq: ['$read', false] }
                      ]
                    },
                    true,
                    false
                  ]
                }
              },
              playerMsgName: {
                $first: {
                  $cond: [{ $eq: ['$senderType', 'player'] }, '$userName', null]
                }
              }
            }
          },
          { $match: { _id: { $ne: '' } } },
          {
            $addFields: {
              unreadRank: { $cond: ['$unread', 0, 1] }
            }
          },
          { $sort: { unreadRank: 1, timestamp: -1 } },
          { $skip: skip },
          { $limit: limit }
        ])
        .toArray(),
      supportCollection.distinct('userEmail', unreadMatch),
      supportCollection
        .aggregate([
          { $match: listMatch },
          { $group: { _id: { $toLower: { $ifNull: ['$userEmail', ''] } } } },
          { $match: { _id: { $ne: '' } } },
          { $count: 'total' }
        ])
        .toArray()
    ]);

    // If an unread thread fell outside this page window, still surface it on page 1
    if (page === 1 && unreadEmails.length > 0) {
      const present = new Set(grouped.map((g) => String(g._id || '').toLowerCase()));
      const missingUnread = unreadEmails
        .map((e) => String(e || '').toLowerCase().trim())
        .filter((e) => e && !present.has(e));

      if (missingUnread.length > 0) {
        const extras = await supportCollection
          .aggregate([
            { $match: { ...listMatch, userEmail: { $in: missingUnread } } },
            { $sort: { timestamp: -1 } },
            {
              $group: {
                _id: { $toLower: { $ifNull: ['$userEmail', ''] } },
                userEmail: { $first: '$userEmail' },
                userName: { $first: '$userName' },
                lastMessage: { $first: '$message' },
                lastAttachment: { $first: { $ifNull: ['$hasAttachment', false] } },
                timestamp: { $first: '$timestamp' },
                senderType: { $first: '$senderType' },
                unread: { $literal: true },
                playerMsgName: {
                  $first: {
                    $cond: [{ $eq: ['$senderType', 'player'] }, '$userName', null]
                  }
                }
              }
            }
          ])
          .toArray();

        grouped.unshift(...extras);
        grouped.sort((a, b) => {
          if (a.unread && !b.unread) return -1;
          if (!a.unread && b.unread) return 1;
          return new Date(b.timestamp || 0) - new Date(a.timestamp || 0);
        });
      }
    }

    const emails = Array.from(
      new Set(grouped.map((g) => String(g.userEmail || '').toLowerCase().trim()).filter(Boolean))
    );

    const nameByEmail = {};
    const countryByEmail = {};
    const blockedSet = new Set();
    if (emails.length > 0) {
      const [users, blockedDocs] = await Promise.all([
        db
          .collection('users')
          .find({ email: { $in: emails } })
          .project({
            email: 1,
            name: 1,
            isDeviceBlocked: 1,
            status: 1,
            lastLoginIp: 1,
            registrationIp: 1,
            lastLoginCountry: 1,
            registrationCountry: 1
          })
          .toArray(),
        db
          .collection('blockedDevices')
          .find({ email: { $in: emails } })
          .project({ email: 1 })
          .toArray()
      ]);
      const sessionIpMap = await buildLatestSessionIpMap(db, emails);
      users.forEach((u) => {
        if (u.email) {
          const em = u.email.toLowerCase().trim();
          nameByEmail[em] = (u.name || '').trim();
          countryByEmail[em] = attachLoginMetaFields(mergeSessionIpIntoUser(u, sessionIpMap));
          if (u.isDeviceBlocked || u.status === 'blocked') blockedSet.add(em);
        }
      });
      blockedDocs.forEach((b) => {
        if (b.email) blockedSet.add(b.email.toLowerCase().trim());
      });
    }

    const resolvePlayerName = (emailKey, fallbackName) => {
      if (!emailKey) return 'Guest';
      if (emailKey.includes('@winningheavenguest.com') || emailKey.startsWith('guest_')) return 'Guest';
      if (nameByEmail[emailKey]) return nameByEmail[emailKey];
      const raw = String(fallbackName || '').trim();
      if (raw && !/^support\s*agent$/i.test(raw) && !/^player$/i.test(raw)) {
        return /^guest(\s*#?\d+)?$/i.test(raw) ? 'Guest' : raw;
      }
      return emailKey.split('@')[0] || 'Guest';
    };

    let conversations = grouped.map((g) => {
      const emailKey = String(g.userEmail || '').toLowerCase().trim();
      const playerName = resolvePlayerName(emailKey, g.playerMsgName || g.userName);
      const preview =
        (g.lastMessage && String(g.lastMessage).trim()) ||
        (g.lastAttachment ? '[Image]' : '');
      const isBlocked = blockedSet.has(emailKey);
      const geo = countryByEmail[emailKey] || {};
      return {
        email: emailKey,
        userEmail: emailKey,
        name: playerName,
        playerName,
        loginCountry: geo.loginCountry || '',
        loginCountryName: geo.loginCountryName || '',
        lastMessage: preview,
        timestamp: g.timestamp,
        unread: !!g.unread,
        isBlocked
      };
    });

    if (!adminDistributorId) {
      const distOwned = await emailsBelongingToDistributors(db, conversations.map((c) => c.email));
      if (distOwned.size > 0) {
        conversations = conversations.filter((c) => !distOwned.has(c.email));
      }
    }

    // Keep legacy `messages` shape so older clients still group something
    const messages = conversations.map((c) => ({
      id: `conv-${c.email}`,
      userEmail: c.email,
      userName: c.name,
      playerName: c.name,
      message: c.lastMessage,
      timestamp: c.timestamp,
      senderType: c.unread ? 'player' : 'admin',
      read: !c.unread
    }));

    return NextResponse.json({
      success: true,
      conversations,
      messages,
      totalConversations: totalConversations[0]?.total || conversations.length,
      unreadCount: unreadEmails.length
    });
  } catch (err) {
    console.error('Fetch Support Messages Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}

// POST new support message (Player or Admin reply)
export async function POST(req) {
  try {
    const body = await req.json();
    const {
      userEmail,
      userName,
      message,
      attachment,
      senderType,
      senderEmail,
      replyTo,
      deviceId,
      deviceFingerprint,
      hardwareFingerprint,
      distributorId: clientDistributorId,
      adminDistributorId: clientAdminDistributorId
    } = body;

    if (!userEmail || !senderType) {
      return NextResponse.json({ success: false, message: 'User email and sender type are required.' }, { status: 400 });
    }

    const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || '';
    const clientUserAgent = req.headers.get('user-agent') || '';

    const db = await getDb();
    const auth = readStaffAuthFromBody(body);
    const emailKeyAuth = userEmail.toLowerCase().trim();
    if (senderType === 'admin') {
      const access = await requireStaffPortalAccess(db, auth);
      if (!access.ok) return authFailureResponse(access);
    } else if (senderType === 'player') {
      const access = await requireStaffOrSelfAccess(db, auth, emailKeyAuth);
      if (!access.ok) return authFailureResponse(access);
    } else {
      return NextResponse.json({ success: false, message: 'Invalid sender type.' }, { status: 400 });
    }

    const supportCollection = db.collection('supportMessages');

    // If message is from a player or guest, enforce permanent device block check
    if (senderType === 'player') {
      const isBlocked = await isDeviceBlocked(db, deviceId, deviceFingerprint, hardwareFingerprint, userEmail, clientIp);
      if (isBlocked) {
        return NextResponse.json({
          success: false,
          isBlocked: true,
          message: 'Your account and device have been permanently blocked from customer support.'
        }, { status: 403 });
      }
    }

    const { distId, distType, distName, userDoc } = await resolveSupportDistributor(
      db,
      userEmail,
      { hintDistributorId: clientDistributorId }
    );

    const adminScopeId = String(clientAdminDistributorId || '').trim();
    if (senderType === 'admin' && distId && adminScopeId !== distId) {
      return NextResponse.json(
        {
          success: false,
          message: 'This player is managed by a distributor office. Open Live Chat from the distributor portal.'
        },
        { status: 403 }
      );
    }

    const newMsg = {
      id: Date.now().toString() + Math.floor(Math.random() * 100).toString(),
      userEmail: userEmail.toLowerCase().trim(),
      // Thread identity = player/guest name (never "Support Agent" on admin replies)
      userName: (() => {
        const emailLower = userEmail.toLowerCase().trim();
        const isGuestEmail =
          emailLower.includes('@winningheavenguest.com') || emailLower.startsWith('guest_');
        if (isGuestEmail) return 'Guest';
        if (senderType === 'admin') {
          return (userDoc?.name || userName || 'Player').trim() || 'Player';
        }
        const cleaned = String(userName || '').trim();
        if (!cleaned || /^support\s*agent$/i.test(cleaned)) {
          return userDoc?.name || 'Player';
        }
        if (/^guest(\s*#?\d+)?$/i.test(cleaned)) return 'Guest';
        return cleaned;
      })(),
      message: message ? message.trim() : '',
      attachment: attachment || '',
      hasAttachment: Boolean(attachment && String(attachment).trim()),
      senderType, // 'player' | 'admin'
      senderEmail: senderEmail ? senderEmail.toLowerCase().trim() : '',
      read: false, // newly sent messages are unread by recipient
      timestamp: new Date().toISOString(),
      distributorId: distId,
      distributorType: distType,
      distributorName: distName,
      deviceId: senderType === 'player' ? (deviceId || userDoc?.deviceId || '') : '',
      deviceFingerprint: senderType === 'player' ? (deviceFingerprint || userDoc?.deviceFingerprint || '') : '',
      hardwareFingerprint: senderType === 'player' ? (hardwareFingerprint || userDoc?.hardwareFingerprint || '') : '',
      ip: senderType === 'player' ? (clientIp || (userDoc?.lastLoginIp || '')) : '',
      adminIp: senderType === 'admin' ? clientIp : '',
      userAgent: clientUserAgent || '',
      replyTo: replyTo && typeof replyTo === 'object' ? {
        id: String(replyTo.id || ''),
        message: String(replyTo.message || '').slice(0, 300),
        senderType: String(replyTo.senderType || 'player'),
        userName: String(replyTo.userName || (replyTo.senderType === 'admin' ? 'Support Agent' : 'Player')),
        hasAttachment: Boolean(replyTo.hasAttachment || replyTo.attachment)
      } : null,
      isEdited: false,
      editedAt: null,
      reactions: {}
    };

    await supportCollection.insertOne(newMsg);

    // Track device session for player messages
    if (senderType === 'player') {
      trackDeviceSession(db, {
        email: userEmail.toLowerCase().trim(),
        name: newMsg.userName || 'Guest',
        role: userDoc?.role || 'player',
        deviceId: newMsg.deviceId,
        deviceFingerprint: newMsg.deviceFingerprint,
        hardwareFingerprint: newMsg.hardwareFingerprint,
        userAgent: clientUserAgent,
        ip: clientIp
      }).catch(() => {});
    }

    // Invalidate stats cache + SSE so Support tab opens the new thread instantly
    cache.del('admin_stats');
    publishAdminEvent('support', { distributorId: distId || '', senderType });

    if (senderType === 'player') {
      notifyStaffAndDistributorAsync(db, {
        title: 'New Support Message',
        body: `${userName || userEmail}: ${(message || 'Attachment').slice(0, 100)}`,
        adminUrl: toPublicAdminPortalPath('/admin/support'),
        distributorUrl: '/distributor/support',
        url: toPublicAdminPortalPath('/admin/support'),
        tag: `support-${newMsg.id}`,
        alertKind: 'support'
      }, distId);
    } else if (senderType === 'admin') {
      const isGuest = userEmail.includes('@winningheavenguest.com') || userEmail.startsWith('guest_');
      if (!isGuest) {
        notifyUserAsync(db, {
          userEmail,
          title: 'Winning Heaven Support 💬',
          message: `${(message || 'Support sent an image/attachment').slice(0, 140)}`,
          type: 'support_reply',
          url: '/?support=open',
          details: [
            { label: 'Sender', value: 'VIP Support Agent' },
            { label: 'Message', value: (message || 'Attachment').slice(0, 80) }
          ],
          actionButton: { text: 'OPEN LIVE CHAT', url: '/?support=open' }
        });
      }
    }

    return NextResponse.json({ success: true, message: newMsg });
  } catch (err) {
    console.error('Create Support Message Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}

// PUT mark support messages as read
export async function PUT(req) {
  try {
    const body = await req.json();
    const { email, role } = body;
    if (!email) {
      return NextResponse.json({ success: false, message: 'User email is required.' }, { status: 400 });
    }

    const db = await getDb();
    const auth = readStaffAuthFromBody(body);
    const emailKeyPut = email.toLowerCase().trim();
    if (role === 'admin') {
      const access = await requireStaffPortalAccess(db, auth);
      if (!access.ok) return authFailureResponse(access);
    } else {
      const access = await requireStaffOrSelfAccess(db, auth, emailKeyPut);
      if (!access.ok) return authFailureResponse(access);
    }

    const supportCollection = db.collection('supportMessages');
    const userEmailKey = email.toLowerCase().trim();

    if (role === 'player') {
      // Player is reading admin messages
      await supportCollection.updateMany(
        { userEmail: userEmailKey, senderType: 'admin', read: false },
        { $set: { read: true, readAt: new Date().toISOString() } }
      );
    } else if (role === 'admin') {
      // Admin is reading player messages
      await supportCollection.updateMany(
        { userEmail: userEmailKey, senderType: 'player', read: false },
        { $set: { read: true, readAt: new Date().toISOString() } }
      );
    } else {
      // Mark all opposing messages as read
      await supportCollection.updateMany(
        { userEmail: userEmailKey, read: false },
        { $set: { read: true, readAt: new Date().toISOString() } }
      );
    }

    // Invalidate stats cache
    cache.del('admin_stats');

    return NextResponse.json({ success: true, message: 'Messages marked as read.' });
  } catch (err) {
    console.error('Update Support Messages Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}

// PATCH edit message or add/remove emoji reactions or delete options
export async function PATCH(req) {
  try {
    const body = await req.json();
    const { id, message, userEmail, action, emoji, userIdentifier, senderEmail, role } = body || {};
    if (!id) {
      return NextResponse.json({ success: false, message: 'Message ID is required.' }, { status: 400 });
    }

    const db = await getDb();
    const auth = readStaffAuthFromBody(body);
    const supportCollection = db.collection('supportMessages');
    const msg = await supportCollection.findOne({ id: String(id) });
    if (!msg) {
      return NextResponse.json({ success: false, message: 'Message not found.' }, { status: 404 });
    }

    const threadEmail = String(msg.userEmail || '').toLowerCase().trim();
    if (role === 'admin') {
      const access = await requireStaffPortalAccess(db, auth);
      if (!access.ok) return authFailureResponse(access);
    } else {
      const access = await requireStaffOrSelfAccess(db, auth, threadEmail);
      if (!access.ok) return authFailureResponse(access);
    }

    const actor = (userIdentifier || senderEmail || userEmail || (role === 'admin' ? 'admin' : 'user')).toLowerCase().trim();

    // 1. Action: Delete for Everyone
    if (action === 'delete_for_everyone') {
      await supportCollection.updateOne(
        { id: String(id) },
        {
          $set: {
            deletedForEveryone: true,
            message: '🚫 This message was deleted',
            attachment: '',
            hasAttachment: false,
            deletedAt: new Date().toISOString()
          }
        }
      );
      publishAdminEvent('support', { distributorId: msg.distributorId || '' });
      return NextResponse.json({ success: true, message: 'Message deleted for everyone.', deletedForEveryone: true });
    }

    // 2. Action: Delete for Me
    if (action === 'delete_for_me') {
      await supportCollection.updateOne(
        { id: String(id) },
        {
          $addToSet: {
            deletedFor: actor
          }
        }
      );
      return NextResponse.json({ success: true, message: 'Message deleted for you.' });
    }

    // 3. Action: Emoji Reaction
    if (action === 'react') {
      if (!emoji) {
        return NextResponse.json({ success: false, message: 'Emoji is required.' }, { status: 400 });
      }
      const voter = actor;
      const reactions = msg.reactions || {};
      const currentVoters = Array.isArray(reactions[emoji]) ? reactions[emoji] : [];
      const hasVoted = currentVoters.includes(voter);
      let updatedVoters;
      if (hasVoted) {
        updatedVoters = currentVoters.filter((v) => v !== voter);
      } else {
        updatedVoters = [...currentVoters, voter];
      }
      if (updatedVoters.length === 0) {
        delete reactions[emoji];
      } else {
        reactions[emoji] = updatedVoters;
      }
      await supportCollection.updateOne({ id: String(id) }, { $set: { reactions } });
      publishAdminEvent('support', { distributorId: msg.distributorId || '' });
      return NextResponse.json({ success: true, reactions });
    }

    // 4. Action: Edit message text
    if (message === undefined || message === null) {
      return NextResponse.json({ success: false, message: 'New message text is required.' }, { status: 400 });
    }
    const trimmed = String(message).trim();
    if (!trimmed) {
      return NextResponse.json({ success: false, message: 'Message cannot be empty.' }, { status: 400 });
    }

    await supportCollection.updateOne(
      { id: String(id) },
      {
        $set: {
          message: trimmed,
          isEdited: true,
          editedAt: new Date().toISOString()
        }
      }
    );

    publishAdminEvent('support', { distributorId: msg.distributorId || '' });
    return NextResponse.json({ success: true, message: 'Message edited successfully.', editedMessage: trimmed });
  } catch (err) {
    console.error('PATCH Support Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}

// DELETE clear chat history or delete specific message
export async function DELETE(req) {
  try {
    const { searchParams } = new URL(req.url);
    const email = searchParams.get('email');
    const msgId = searchParams.get('id');

    const db = await getDb();
    const auth = mergeStaffAuth(searchParams, null);
    const supportCollection = db.collection('supportMessages');

    if (msgId) {
      const access = await requireStaffPortalAccess(db, auth);
      if (!access.ok) return authFailureResponse(access);
      await supportCollection.deleteOne({ id: String(msgId) });
      cache.del('admin_stats');
      return NextResponse.json({ success: true, message: 'Message deleted successfully.' });
    }

    if (email) {
      const access = await requireStaffPortalAccess(db, auth);
      if (!access.ok) return authFailureResponse(access);

      const emailKey = email.toLowerCase().trim();
      if (!emailKey) {
        return NextResponse.json({ success: false, message: 'Player email is required.' }, { status: 400 });
      }

      const adminDistributorId = (searchParams.get('adminDistributorId') || '').trim();
      const filter = {
        $expr: { $eq: [{ $toLower: { $ifNull: ['$userEmail', ''] } }, emailKey] }
      };
      if (adminDistributorId) {
        filter.distributorId = adminDistributorId;
      }

      const result = await supportCollection.deleteMany(filter);
      cache.del('admin_stats');
      publishAdminEvent('support', { distributorId: adminDistributorId });
      return NextResponse.json({
        success: true,
        message: 'Conversation deleted.',
        deletedCount: result.deletedCount || 0
      });
    }

    return NextResponse.json({ success: false, message: 'Missing email or message ID.' }, { status: 400 });
  } catch (err) {
    console.error('DELETE Support Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}

