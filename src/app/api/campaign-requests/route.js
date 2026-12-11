import { NextResponse } from 'next/server';
import { toPublicAdminPortalPath } from '../../../lib/adminPortalPath';
import { getDb } from '../../../lib/mongodb';
import { cache } from '../../../lib/cache';
import { notifyStaffAsync } from '../../../lib/pushNotifications';
import { notifyUserAsync } from '../../../lib/userAlertService';
import {
  authFailureResponse,
  readStaffAuthFromSearchParams,
  requireStaffOrSelfAccess,
  requireStaffPortalAccess
} from '../../../lib/staffApiAuth';

async function getAdBudgetLimit(db) {
  const settings = await db.collection('settings').findOne({ id: 'global_settings' });
  return Number(settings?.adBudgetLimit) > 0 ? Number(settings.adBudgetLimit) : 6000;
}

// GET campaign requests
export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const agentEmail = searchParams.get('agentEmail');

    const db = await getDb();
    const auth = readStaffAuthFromSearchParams(searchParams);
    const campaignsCollection = db.collection('campaignRequests');

    let query = {};
    if (agentEmail) {
      query.agentEmail = agentEmail.toLowerCase().trim();
    }

    // Single campaign with full proof (inspect modal)
    const campaignId = searchParams.get('id');
    if (campaignId) {
      const one = await campaignsCollection.findOne({ id: String(campaignId) });
      if (!one) {
        return NextResponse.json({ success: false, message: 'Campaign not found.' }, { status: 404 });
      }
      const owner = String(one.agentEmail || '').toLowerCase().trim();
      const access = await requireStaffOrSelfAccess(db, auth, owner);
      if (!access.ok) return authFailureResponse(access);
      return NextResponse.json({ success: true, campaign: one });
    }

    if (agentEmail) {
      const access = await requireStaffOrSelfAccess(db, auth, agentEmail);
      if (!access.ok) return authFailureResponse(access);
    } else {
      const access = await requireStaffPortalAccess(db, auth, { superAdminOnly: true });
      if (!access.ok) return authFailureResponse(access);
    }

    // List: never ship base64 paymentProof (inspect loads via ?id=)
    const campaigns = await campaignsCollection
      .find(query)
      .project({ paymentProof: 0 })
      .sort({ createdAt: -1 })
      .toArray();

    const lean = campaigns.map((c) => ({
      ...c,
      // Keep truthy paymentProof so existing UI "Inspect" buttons still render;
      // actual image is fetched on click via ?id=
      paymentProof: c.hasPaymentProof === false ? '' : '1',
      hasPaymentProof: c.hasPaymentProof !== false
    }));

    // If querying for a specific agent, calculate their remaining budget limit
    const budgetCap = await getAdBudgetLimit(db);
    let remainingLimit = budgetCap;
    if (agentEmail) {
      const activeCampaigns = lean.filter(c => c.status !== 'REJECTED');
      const totalSpent = activeCampaigns.reduce((sum, c) => sum + parseFloat(c.budget || 0), 0);
      remainingLimit = Math.max(0, budgetCap - totalSpent);
    }

    return NextResponse.json({
      success: true,
      campaigns: lean,
      remainingLimit
    });
  } catch (err) {
    console.error('Fetch Campaigns API Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}

// POST create a campaign request
export async function POST(req) {
  try {
    const {
      agentEmail,
      agentCode,
      budget,
      campaignName,
      facebookPageLink,
      startDate,
      endDate,
      notes,
      paymentProof
    } = await req.json();

    if (!agentEmail || !agentCode || !budget || !campaignName || !facebookPageLink || !startDate || !endDate) {
      return NextResponse.json({ success: false, message: 'All fields (budget, campaign name, facebook link, dates) are required.' }, { status: 400 });
    }

    const db = await getDb();
    const campaignsCollection = db.collection('campaignRequests');

    // Double check agent limit
    const cleanEmail = agentEmail.toLowerCase().trim();
    const budgetCap = await getAdBudgetLimit(db);
    const agentCampaigns = await campaignsCollection.find({ agentEmail: cleanEmail }).toArray();
    const totalSpent = agentCampaigns.filter(c => c.status !== 'REJECTED').reduce((sum, c) => sum + parseFloat(c.budget || 0), 0);
    const remainingLimit = Math.max(0, budgetCap - totalSpent);

    const budgetVal = parseFloat(budget);
    if (budgetVal > remainingLimit) {
      return NextResponse.json({ success: false, message: `Budget exceeds your remaining limit of $${remainingLimit.toFixed(2)}` }, { status: 400 });
    }

    const newRequest = {
      id: Date.now().toString() + Math.floor(Math.random() * 100).toString(),
      agentEmail: cleanEmail,
      agentCode: agentCode.toUpperCase().trim(),
      budget: budgetVal,
      campaignName: campaignName.trim(),
      facebookPageLink: facebookPageLink.trim(),
      startDate: startDate.trim(),
      endDate: endDate.trim(),
      notes: (notes || '').trim(),
      paymentProof: paymentProof || '', // Base64 screenshot proof
      hasPaymentProof: Boolean(paymentProof && String(paymentProof).trim()),
      status: 'PENDING',
      trackingLink: '',
      createdAt: new Date().toISOString()
    };

    await campaignsCollection.insertOne(newRequest);
    cache.del('admin_stats');

    notifyStaffAsync(db, {
      title: 'New Campaign Request',
      body: `${cleanEmail} · $${budgetVal.toFixed(2)} · ${campaignName.trim()}`,
      url: toPublicAdminPortalPath('/admin/campaign_requests'),
      tag: `campaign-${newRequest.id}`,
      alertKind: 'campaign'
    });

    return NextResponse.json({
      success: true,
      campaign: newRequest,
      message: 'Campaign request submitted successfully!'
    });
  } catch (err) {
    console.error('Submit Campaign API Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}

// PUT approve/reject campaign request
export async function PUT(req) {
  try {
    const { id, status, trackingLink } = await req.json();

    if (!id || !status) {
      return NextResponse.json({ success: false, message: 'ID and status are required.' }, { status: 400 });
    }

    const db = await getDb();
    const campaignsCollection = db.collection('campaignRequests');

    const matched = await campaignsCollection.findOne({ id });
    if (!matched) {
      return NextResponse.json({ success: false, message: 'Campaign request not found.' }, { status: 404 });
    }

    const updateFields = { status };
    if (status === 'APPROVED') {
      updateFields.trackingLink = trackingLink || `https://winningheaven.com/?agent=${matched.agentCode}&campaign=${encodeURIComponent(matched.campaignName)}`;
    }

    await campaignsCollection.updateOne(
      { id },
      { $set: updateFields }
    );

    cache.del('admin_stats');

    if (matched.agentEmail) {
      if (status === 'APPROVED') {
        notifyUserAsync(db, {
          userEmail: matched.agentEmail,
          title: 'Campaign Request Approved 🚀',
          message: `Your campaign "${matched.campaignName}" has been approved! Your tracking link is ready.`,
          type: 'campaign_approved',
          url: '/affiliates',
          details: [
            { label: 'Campaign', value: matched.campaignName },
            { label: 'Budget', value: `$${parseFloat(matched.budget || 0).toFixed(2)}` },
            { label: 'Tracking Link', value: updateFields.trackingLink || '' },
            { label: 'Status', value: 'Approved & Active' }
          ],
          actionButton: { text: 'VIEW CAMPAIGN', url: '/affiliates' }
        });
      } else if (status === 'REJECTED') {
        notifyUserAsync(db, {
          userEmail: matched.agentEmail,
          title: 'Campaign Request Declined ❌',
          message: `Your campaign request "${matched.campaignName}" was declined.`,
          type: 'campaign_rejected',
          url: '/affiliates',
          details: [
            { label: 'Campaign', value: matched.campaignName },
            { label: 'Budget', value: `$${parseFloat(matched.budget || 0).toFixed(2)}` },
            { label: 'Status', value: 'Declined' }
          ],
          actionButton: { text: 'CONTACT SUPPORT', url: '/?support=open' }
        });
      }
    }

    return NextResponse.json({
      success: true,
      message: `Campaign request status updated to ${status}!`
    });
  } catch (err) {
    console.error('Update Campaign API Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}
