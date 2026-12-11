import { NextResponse } from 'next/server';
import { getDb, resetMongoConnection } from '../../../../lib/mongodb';
import { cache } from '../../../../lib/cache';
import { applyStaffGameFilter } from '../../../../lib/staffGameAccess';
import { typeBExclusionFilter } from '../../../../lib/typeBDistributors';
import { distributorSupportUnreadQuery, hqSupportListMatch } from '../../../../lib/supportDistributor';
import { jsonOk } from '../../../../lib/apiResponse';
import {
  authFailureResponse,
  readStaffAuthFromSearchParams,
  requireStaffPortalAccess
} from '../../../../lib/staffApiAuth';

async function aggregateFinancialTotals(db, baseQuery) {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);

  const rows = await db.collection('transactions').aggregate([
    {
      $match: {
        ...baseQuery,
        status: 'SUCCESS',
        type: { $in: ['DEPOSIT', 'WITHDRAW'] },
        isDepositFromCashout: { $ne: true }
      }
    },
    {
      $addFields: {
        txDate: {
          $cond: [
            { $eq: [{ $type: '$date' }, 'date'] },
            '$date',
            { $toDate: '$date' }
          ]
        }
      }
    },
    { $match: { txDate: { $gte: startOfYesterday } } },
    {
      $group: {
        _id: {
          type: '$type',
          period: {
            $cond: [{ $gte: ['$txDate', startOfToday] }, 'today', 'yesterday']
          }
        },
        total: {
          $sum: {
            $cond: [
              { $eq: ['$type', 'WITHDRAW'] },
              { $toDouble: { $ifNull: ['$payoutSent', { $ifNull: ['$amount', 0] }] } },
              { $toDouble: { $ifNull: ['$amount', 0] } }
            ]
          }
        }
      }
    }
  ]).toArray();

  let todayDeposits = 0;
  let todayWithdrawals = 0;
  let yesterdayDeposits = 0;
  let yesterdayWithdrawals = 0;

  for (const row of rows) {
    const amount = row.total || 0;
    const isToday = row._id.period === 'today';
    if (row._id.type === 'DEPOSIT') {
      if (isToday) todayDeposits += amount;
      else yesterdayDeposits += amount;
    } else if (row._id.type === 'WITHDRAW') {
      if (isToday) todayWithdrawals += amount;
      else yesterdayWithdrawals += amount;
    }
  }

  return { todayDeposits, todayWithdrawals, yesterdayDeposits, yesterdayWithdrawals };
}

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const adminRole = searchParams.get('adminRole');
    const adminDistributorId = searchParams.get('adminDistributorId');
    const adminEmail = searchParams.get('adminEmail');
    const auth = readStaffAuthFromSearchParams(searchParams);

    const db = await getDb();
    const access = await requireStaffPortalAccess(db, auth);
    if (!access.ok) return authFailureResponse(access);

    const cacheKey = `admin_stats_${adminRole || 'anon'}_${adminDistributorId || 'global'}_${adminEmail || 'all'}`;
    const cachedStats = cache.get(cacheKey);
    if (cachedStats) {
      return jsonOk({ success: true, stats: cachedStats }, { cacheSeconds: 0 });
    }

    let baseQuery = {};
    if (adminDistributorId) {
      baseQuery.distributorId = adminDistributorId;
    } else {
      baseQuery = await typeBExclusionFilter(db);
    }

    let requestsQuery = {
      ...baseQuery,
      status: 'PENDING',
      $or: [
        { awaitingCoinsApproval: { $ne: true } },
        { awaitingCoinsApproval: { $exists: false } },
        { awaitingCoinsApproval: null }
      ]
    };
    let coinsQuery = { ...baseQuery, status: { $in: ['PENDING', 'CLAIM_REQUESTED'] } };
    if (adminEmail) {
      requestsQuery = await applyStaffGameFilter(db, requestsQuery, adminEmail);
      coinsQuery = await applyStaffGameFilter(db, coinsQuery, adminEmail);
    }

    const supportUnreadQuery = adminDistributorId
      ? await distributorSupportUnreadQuery(db, adminDistributorId)
      : { senderType: 'player', read: false, ...hqSupportListMatch() };

    const [
      pendingRequestsCount,
      pendingTransactionsCount,
      pendingCoinsCount,
      unreadChatUsers,
      pendingWebsitePaymentsCount,
      pendingAffiliateCommissionsCount,
      pendingCampaignRequestsCount,
      financialTotals
    ] = await Promise.all([
      db.collection('accountRequests').countDocuments(requestsQuery),
      db.collection('transactions').countDocuments({
        ...baseQuery,
        status: 'PENDING',
        type: { $nin: ['WEBSITE_COMMISSION_PAYMENT', 'COMMISSION_WITHDRAW', 'AFFILIATE_COMMISSION_WITHDRAW'] }
      }),
      db.collection('coinsNotifications').countDocuments(coinsQuery),
      db.collection('supportMessages').distinct('userEmail', supportUnreadQuery),
      adminDistributorId
        ? db.collection('transactions').countDocuments({
            type: { $in: ['WEBSITE_COMMISSION_PAYMENT', 'COMMISSION_WITHDRAW'] },
            distributorId: adminDistributorId,
            status: 'PENDING'
          })
        : db.collection('transactions').countDocuments({
            type: 'WEBSITE_COMMISSION_PAYMENT',
            status: 'PENDING'
          }),
      adminDistributorId
        ? Promise.resolve(0)
        : db.collection('transactions').countDocuments({ type: 'AFFILIATE_COMMISSION_WITHDRAW', status: 'PENDING' }),
      adminDistributorId
        ? Promise.resolve(0)
        : db.collection('campaignRequests').countDocuments({ status: 'PENDING' }),
      aggregateFinancialTotals(db, baseQuery)
    ]);

    const stats = {
      ...financialTotals,
      pendingRequestsCount,
      pendingTransactionsCount,
      pendingCoinsCount,
      pendingChatsCount: unreadChatUsers.length,
      pendingWebsitePaymentsCount,
      pendingAffiliateCommissionsCount,
      pendingCampaignRequestsCount
    };

    // Short TTL — coins badge must move within ~1s of finance approve on VPS
    cache.set(cacheKey, stats, 2);

    return jsonOk({ success: true, stats }, { cacheSeconds: 0 });
  } catch (err) {
    console.error('Fetch Admin Stats Error:', err);
    if (err?.name === 'MongoServerSelectionError' || err?.name === 'MongoNetworkTimeoutError' || err?.message?.includes('timed out')) {
      resetMongoConnection();
    }
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}
