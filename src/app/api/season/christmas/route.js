import { NextResponse } from 'next/server';
import { getDb } from '../../../../lib/mongodb';
import { loadMergedFrontendSettings } from '../../../../lib/playerFrontendSettings';

function normalizeOffers(settings) {
  const raw = settings?.christmasOffers;
  if (!Array.isArray(raw) || raw.length === 0) {
    return [
      { id: 1, name: 'Santa Surprise', percent: 120 },
      { id: 2, name: 'North Pole Reload', percent: 100 },
      { id: 3, name: 'Snowfall Jackpot', percent: 150 }
    ];
  }
  return raw.map((o, i) => ({
    id: Number(o.id ?? i + 1),
    name: String(o.name || `Offer ${i + 1}`),
    percent: Number(o.percent) || 0
  }));
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const email = String(searchParams.get('email') || '').toLowerCase().trim();
    if (!email) {
      return NextResponse.json({ success: false, message: 'Email required.' }, { status: 400 });
    }

    const db = await getDb();
    const user = await db.collection('users').findOne(
      { email },
      { projection: { email: 1, claimedChristmasOffer: 1, pendingDepositBonusPercent: 1 } }
    );

    return NextResponse.json({
      success: true,
      claimedOffer: user?.claimedChristmasOffer || null,
      bonusPercent: user?.pendingDepositBonusPercent || user?.claimedChristmasOffer?.percent || 0
    });
  } catch (err) {
    console.error('Christmas season GET error:', err);
    return NextResponse.json({ success: false, message: 'Server error.' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const email = String(body.email || '').toLowerCase().trim();
    const offerId = Number(body.offerId);
    let name = String(body.name || '').trim();
    let percent = Number(body.bonusPercent);

    if (!email) {
      return NextResponse.json({ success: false, message: 'Email required.' }, { status: 400 });
    }

    const settings = await loadMergedFrontendSettings();
    if (settings?.christmasActive === false) {
      return NextResponse.json({ success: false, message: 'Christmas event is not active.' }, { status: 403 });
    }

    const offers = normalizeOffers(settings);
    const match = offers.find((o) => o.id === offerId);
    if (!match) {
      return NextResponse.json({ success: false, message: 'Invalid offer.' }, { status: 400 });
    }

    if (!Number.isFinite(percent) || percent <= 0) percent = match.percent;
    if (!name) name = match.name;
    if (percent > match.percent) percent = match.percent;

    const offerObj = {
      id: offerId,
      name,
      percent,
      claimedAt: new Date().toISOString()
    };

    const db = await getDb();
    await db.collection('users').updateOne(
      { email },
      {
        $set: {
          claimedChristmasOffer: offerObj,
          pendingDepositBonusPercent: percent,
          pendingBonusPromoTitle: `Christmas ${name}`
        }
      },
      { upsert: false }
    );

    return NextResponse.json({ success: true, claimedOffer: offerObj });
  } catch (err) {
    console.error('Christmas season POST error:', err);
    return NextResponse.json({ success: false, message: 'Server error.' }, { status: 500 });
  }
}