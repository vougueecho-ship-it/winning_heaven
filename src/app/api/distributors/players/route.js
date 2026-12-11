import { NextResponse } from 'next/server';
import { getDb } from '../../../../lib/mongodb';
import { cache } from '../../../../lib/cache';
import {
  collectPlayerGameTitles,
  createHqPendingAccountRequests,
  purgeAccountAccess,
  wipePlayerGameAccess
} from '../../../../lib/sessionRevoke';
import { notifyUserAsync } from '../../../../lib/userAlertService';
import {
  authFailureResponse,
  mergeStaffAuth,
  readStaffAuthFromBody,
  readStaffAuthFromSearchParams,
  requireStaffPortalOrDistributor
} from '../../../../lib/staffApiAuth';
import { hashPassword } from '../../../../lib/passwordAuth';

// GET players for a distributor (Fallback or direct list)
export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const distributorId = searchParams.get('distributorId');

    if (!distributorId) {
      return NextResponse.json({ success: false, message: 'Distributor ID parameter is required.' }, { status: 400 });
    }

    const db = await getDb();
    const auth = readStaffAuthFromSearchParams(searchParams);
    const access = await requireStaffPortalOrDistributor(db, auth, distributorId);
    if (!access.ok) return authFailureResponse(access);

    const usersCollection = db.collection('users');
    const players = await usersCollection.find({ distributorId, role: 'user' }).toArray();

    return NextResponse.json({ success: true, players });
  } catch (err) {
    console.error('Fetch Distributor Players Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}

// POST create player under distributor
export async function POST(req) {
  try {
    const body = await req.json();
    const { name, email, password, distributorId } = body;

    if (!name || !email || !password || !distributorId) {
      return NextResponse.json({ success: false, message: 'Name, email, password and distributorId are required.' }, { status: 400 });
    }

    const cleanEmail = email.toLowerCase().trim();
    const db = await getDb();
    const auth = readStaffAuthFromBody(body);
    const access = await requireStaffPortalOrDistributor(db, auth, distributorId);
    if (!access.ok) return authFailureResponse(access);
    
    // Check distributor exists
    const distributor = await db.collection('distributors').findOne({ id: distributorId });
    if (!distributor) {
      return NextResponse.json({ success: false, message: 'Parent distributor not found.' }, { status: 404 });
    }

    // Check user already exists
    const existing = await db.collection('users').findOne({ email: cleanEmail });
    if (existing) {
      return NextResponse.json({ success: false, message: `Account with email "${cleanEmail}" is already registered.` }, { status: 400 });
    }

    const uniqueReferral = Math.random().toString(36).substring(2, 7).toUpperCase();

    const newUser = {
      name: name.trim(),
      email: cleanEmail,
      password: hashPassword(password.trim()),
      role: 'user',
      coins: 0,
      referralCode: uniqueReferral,
      referredBy: '',
      distributorId: distributorId,
      createdAt: new Date().toISOString()
    };

    await db.collection('users').insertOne(newUser);
    cache.del('admin_stats');

    await db.collection('supportMessages').updateMany(
      {
        userEmail: cleanEmail,
        $or: [{ distributorId: { $exists: false } }, { distributorId: null }, { distributorId: '' }]
      },
      {
        $set: {
          distributorId,
          distributorType: distributor.type || 'A',
          distributorName: distributor.name || ''
        }
      }
    );

    notifyUserAsync(db, {
      userEmail: cleanEmail,
      title: 'Welcome to Winning Heaven! 🎰',
      message: `Your account has been created by administration! You can now log in and play top sweepstakes games with 24/7 instant cashouts.`,
      type: 'user_created',
      url: '/login',
      details: [
        { label: 'Login Email', value: cleanEmail },
        { label: 'Temporary Password', value: password.trim() },
        { label: 'Status', value: 'Active Account' }
      ],
      actionButton: { text: 'LOG IN TO PLAY', url: '/login' }
    });

    return NextResponse.json({ success: true, message: 'Player registered successfully!', player: newUser });
  } catch (err) {
    console.error('Create Distributor Player Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}

// PUT reset player password under distributor
export async function PUT(req) {
  try {
    const body = await req.json();
    const { email, password, distributorId } = body;

    if (!email || !password || !distributorId) {
      return NextResponse.json({ success: false, message: 'Email, password and distributorId are required.' }, { status: 400 });
    }

    const cleanEmail = email.toLowerCase().trim();
    const db = await getDb();
    const auth = readStaffAuthFromBody(body);
    const access = await requireStaffPortalOrDistributor(db, auth, distributorId);
    if (!access.ok) return authFailureResponse(access);

    // Verify player belongs to this distributor
    const player = await db.collection('users').findOne({ email: cleanEmail, distributorId });
    if (!player) {
      return NextResponse.json({ success: false, message: 'Player not found or does not belong to your distributor panel.' }, { status: 404 });
    }

    await db.collection('users').updateOne(
      { email: cleanEmail },
      { $set: { password: hashPassword(password.trim()) } }
    );

    notifyUserAsync(db, {
      userEmail: cleanEmail,
      title: 'Account Password Reset 🔒',
      message: `Your Winning Heaven account password has been reset by administration.`,
      type: 'password_reset',
      url: '/login',
      details: [
        { label: 'Email', value: cleanEmail },
        { label: 'New Password', value: password.trim() }
      ],
      actionButton: { text: 'LOG IN NOW', url: '/login' }
    });

    return NextResponse.json({ success: true, message: 'Player password reset successfully!' });
  } catch (err) {
    console.error('Reset Player Password Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}

// DELETE: release to HQ (query) or permanent block (JSON body mode=block)
export async function DELETE(req) {
  try {
    let email = null;
    let distributorId = null;
    let mode = 'release';
    let deleteBody = null;
    const { searchParams } = new URL(req.url);

    const contentType = req.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      deleteBody = await req.json();
      email = deleteBody.email;
      distributorId = deleteBody.distributorId;
      mode = (deleteBody.mode || 'block').toLowerCase();
    } else {
      email = searchParams.get('email');
      distributorId = searchParams.get('distributorId');
      mode = 'release';
    }

    if (!email || !distributorId) {
      return NextResponse.json({ success: false, message: 'Email and distributorId are required.' }, { status: 400 });
    }

    const cleanEmail = email.toLowerCase().trim();
    const db = await getDb();
    const auth = mergeStaffAuth(searchParams, deleteBody);
    const access = await requireStaffPortalOrDistributor(db, auth, distributorId);
    if (!access.ok) return authFailureResponse(access);

    const player = await db.collection('users').findOne({ email: cleanEmail, distributorId });
    if (!player) {
      return NextResponse.json({ success: false, message: 'Player not found or does not belong to your distributor panel.' }, { status: 404 });
    }

  if (mode === 'block') {
      const restoreGameTitles = await collectPlayerGameTitles(db, cleanEmail);
      await db.collection('users').deleteOne({ email: cleanEmail });
      await purgeAccountAccess(db, cleanEmail, player, {
        deletedBy: 'distributor',
        wipeGameAccess: true,
        restoreGameTitles: []
      });
      cache.del('admin_stats');
      return NextResponse.json({ success: true, message: 'Player blocked and removed from the system.' });
    }

    const restoreGameTitles = await collectPlayerGameTitles(db, cleanEmail);
    await wipePlayerGameAccess(db, cleanEmail);
    await db.collection('users').updateOne(
      { email: cleanEmail },
      {
        $set: {
          distributorId: '',
          releasedFromDistributorId: distributorId,
          releasedToHqAt: new Date().toISOString()
        }
      }
    );
    if (restoreGameTitles.length > 0) {
      await createHqPendingAccountRequests(db, cleanEmail, restoreGameTitles, player.name || '');
    }
    cache.del('admin_stats');

    return NextResponse.json({
      success: true,
      message: 'Player released to Winning Heaven HQ. They now appear in Super Admin Player Accounts; new requests route to HQ.'
    });
  } catch (err) {
    console.error('Delete Distributor Player Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}
