import { NextResponse } from 'next/server';
import { getDb } from '../../../../lib/mongodb';
import { cache } from '../../../../lib/cache';
import { invalidateTypeBDistributorCache } from '../../../../lib/typeBDistributors';
import { publishAdminEvent } from '../../../../lib/adminEvents';
import {
  clearSessionRevoke,
  createHqPendingAccountRequests,
  wipePlayerGameAccess
} from '../../../../lib/sessionRevoke';
import { restoreDistributorFromArchive } from '../../../../lib/restoreDistributor';
import { parseAdminRoles } from '../../../../lib/apiStaffAuth';
import { isEnvSuperAdminEmail } from '../../../../lib/adminEnv';
import {
  readStaffAuthFromSearchParams,
  requireStaffPortalAccess
} from '../../../../lib/staffApiAuth';

function isSuperAdminCaller(adminRole, adminEmail) {
  const roles = parseAdminRoles(adminRole);
  if (roles.includes('admin')) return true;
  return isEnvSuperAdminEmail(adminEmail);
}

/** Strip distributor ownership so HQ Super Admin owns this player's ops. */
async function movePlayerOpsToHq(db, cleanEmail, formerDistributorId = '') {
  const hqTag = {
    distributorId: '',
    distributorType: '',
    distributorName: ''
  };
  const emailFilter = { userEmail: cleanEmail };
  await Promise.all([
    db.collection('transactions').updateMany(emailFilter, {
      $set: {
        ...hqTag,
        ...(formerDistributorId
          ? { formerDistributorId: String(formerDistributorId) }
          : {})
      }
    }),
    db.collection('coinsNotifications').updateMany(emailFilter, { $set: hqTag }),
    db.collection('supportMessages').updateMany(emailFilter, { $set: hqTag }),
    db.collection('accountRequests').updateMany(emailFilter, { $set: hqTag })
  ]);
}

// GET deleted players list (Super Admin only)
export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const auth = readStaffAuthFromSearchParams(searchParams);
    const db = await getDb();
    const access = await requireStaffPortalAccess(db, auth, { superAdminOnly: true });
    if (!access.ok) {
      return NextResponse.json(
        { success: false, message: access.message || 'Access denied.' },
        { status: access.status || 403 }
      );
    }

    const deletedCollection = db.collection('deletedUsers');

    const deletedPlayers = await deletedCollection
      .find({})
      .sort({ deletedAt: -1 })
      .toArray();

    return NextResponse.json({ success: true, deletedPlayers });
  } catch (err) {
    console.error('Fetch Deleted Players Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}

// POST restore player / Undo delete (Super Admin only)
export async function POST(req) {
  try {
    const { email } = await req.json();

    if (!email) {
      return NextResponse.json({ success: false, message: 'Player email is required to restore.' }, { status: 400 });
    }

    const cleanEmail = email.toLowerCase().trim();
    const db = await getDb();

    // Find the deleted record (player or distributor)
    const deletedRecord = await db.collection('deletedUsers').findOne({ email: cleanEmail });
    if (!deletedRecord) {
      return NextResponse.json({ success: false, message: 'Deleted account not found.' }, { status: 404 });
    }

    const {
      deletedAt,
      _id,
      deletedEntityType,
      deletedBy,
      wipeGameAccess,
      restoreGameTitles,
      ...original
    } = deletedRecord;

    // Restore a deleted distributor + re-link players / ops traffic back to them.
    if (deletedEntityType === 'distributor' || original.role === 'distributor') {
      const result = await restoreDistributorFromArchive(db, deletedRecord);
      if (!result.success) {
        return NextResponse.json({ success: false, message: result.message }, { status: 400 });
      }
      return NextResponse.json({
        success: true,
        message: result.message,
        reLinkedPlayers: result.reLinkedPlayers
      });
    }

    // Check if player email already occupied in active users in the meantime
    const activeCheck = await db.collection('users').findOne({ email: cleanEmail });
    if (activeCheck) {
      return NextResponse.json({ success: false, message: 'An active user account with this email already exists now. Cannot restore.' }, { status: 400 });
    }

    const mustWipeGames =
      wipeGameAccess === true ||
      deletedBy === 'distributor';

    // Distributor-deleted player → unlink from distributor so new work is HQ Super Admin.
    const restoreUser = { ...original };
    const formerDistributorId = String(original.distributorId || '').trim();
    let requeued = 0;
    if (mustWipeGames) {
      restoreUser.distributorId = '';
      delete restoreUser.distributorType;
      delete restoreUser.distributorName;
      if (formerDistributorId) {
        restoreUser.formerDistributorId = formerDistributorId;
      }
    }

    await db.collection('users').insertOne(restoreUser);

    if (mustWipeGames) {
      // Old distributor game credentials stay wiped — HQ creates fresh accounts.
      await wipePlayerGameAccess(db, cleanEmail);

      // Move deposits / withdraws / coins / support queues to Super Admin panel
      await movePlayerOpsToHq(db, cleanEmail, formerDistributorId);

      // Re-queue PENDING create-account options under HQ Requests tab
      const titles = Array.isArray(restoreGameTitles) ? restoreGameTitles : [];
      requeued = await createHqPendingAccountRequests(
        db,
        cleanEmail,
        titles,
        restoreUser.name || ''
      );

      publishAdminEvent('requests', { distributorId: '', userEmail: cleanEmail });
      publishAdminEvent('transactions', { distributorId: '', userEmail: cleanEmail });
      publishAdminEvent('coins', { distributorId: '', userEmail: cleanEmail });
    }

    await db.collection('deletedUsers').deleteOne({ email: cleanEmail });

    // Allow login immediately after Undo
    clearSessionRevoke(cleanEmail);

    cache.del('admin_stats');

    let message = 'Player restored with their previous game accounts.';
    if (mustWipeGames) {
      message = requeued > 0
        ? `Player restored under YOUR panel (HQ). Old game accounts cleared. ${requeued} game(s) are in Requests — create new accounts there. Deposits/withdraws/support now come to you.`
        : 'Player restored under YOUR panel (HQ). Old game accounts cleared. Unlinked from distributor — player can Request / Create games. Deposits/withdraws/support now come to you.';
    }

    return NextResponse.json({
      success: true,
      message,
      wipedGameAccess: mustWipeGames,
      requeuedRequests: requeued,
      games: Array.isArray(restoreGameTitles) ? restoreGameTitles : []
    });
  } catch (err) {
    console.error('Restore Player Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}

/** Permanently remove archive rows (does not restore accounts). Super Admin only. */
export async function DELETE(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const { email, purgeAll, adminRole, adminEmail } = body;

    if (!isSuperAdminCaller(adminRole, adminEmail)) {
      return NextResponse.json(
        { success: false, message: 'Access denied. Super Admin only.' },
        { status: 403 }
      );
    }

    const db = await getDb();
    const deletedCollection = db.collection('deletedUsers');

    if (purgeAll === true) {
      const result = await deletedCollection.deleteMany({});
      cache.del('admin_stats');
      return NextResponse.json({
        success: true,
        message: `Permanently removed ${result.deletedCount || 0} archived account(s).`,
        deletedCount: result.deletedCount || 0
      });
    }

    const cleanEmail = String(email || '').toLowerCase().trim();
    if (!cleanEmail) {
      return NextResponse.json(
        { success: false, message: 'Email is required, or set purgeAll to remove the full archive.' },
        { status: 400 }
      );
    }

    const result = await deletedCollection.deleteOne({ email: cleanEmail });
    if (result.deletedCount === 0) {
      return NextResponse.json({ success: false, message: 'Archived account not found.' }, { status: 404 });
    }

    cache.del('admin_stats');
    return NextResponse.json({
      success: true,
      message: 'Archived account permanently deleted (cannot be restored).'
    });
  } catch (err) {
    console.error('Permanent delete archived account error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}
