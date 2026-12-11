import { NextResponse } from 'next/server';
import { getDb } from '../../../../lib/mongodb';
import { cache } from '../../../../lib/cache';
import { compressDataUrlIfNeeded } from '../../../../lib/serverImageCompress';
import { loadMergedFrontendSettings } from '../../../../lib/playerFrontendSettings';
import {
  authFailureResponse,
  readStaffAuthFromBody,
  requireStaffPortalAccess
} from '../../../../lib/staffApiAuth';

const DEFAULT_SETTINGS = {
  id: 'frontend_settings',
  logoUrl: '/winning_heaven_logo.png',
  loginBgUrl: '/casino_vip_hero.jpg',
  notificationSoundUrl: 'https://raw.githubusercontent.com/AUTOMATIC1111/stable-diffusion-webui/master/notification.mp3',
  withdrawNotice: 'Fastest Withdrawals inside 5 Minutes!',
  cashoutNotice: 'Standard cashout processing hours: 24/7 Instant Processing',
  androidAppUrl: '/downloads/winning-heaven.apk',
  iosAppUrl: '',
  getAppEnabled: false,
  chimeActive: true,
  venmoActive: true,
  cashappActive: true,
  applePayTeaser: false,
  googlePayTeaser: false,
  firstDepositBonus: 300,
  signupFreeplay: 3,
  minimumDepositLimit: 5,
  minimumWithdrawalLimit: 5,
  freeplayMinWithdraw: 30,
  defaultMinWithdraw: 25,
  withdrawTier1Multiplier: 5,
  withdrawTier2Multiplier: 3,
  withdrawTier1MinDeposit: 5,
  withdrawTier1MaxDeposit: 50,
  withdrawTier1Basis: 'coins',
  withdrawTier2Basis: 'deposit',
  withdrawCalculationBasis: '',
  freeplayMaxCashout: 30,
  freeplayUnlockDeposit: 10,
  cashoutTiers: [
    { depositRange: '$5 - $9', multiplier: '5x', minCashoutExample: '$25.00', note: 'Fast 5-minute payout' },
    { depositRange: '$10 - $19', multiplier: '5x', minCashoutExample: '$50.00', note: 'Standard Cashout' },
    { depositRange: '$20 - $49', multiplier: '6x', minCashoutExample: '$120.00', note: 'VIP Express Payout' },
    { depositRange: '$50 - $99', multiplier: '6x', minCashoutExample: '$250.00', note: 'High Roller Tier' },
    { depositRange: '$100+', multiplier: '12x+', minCashoutExample: '$2,000.00+', note: 'Unlimited VIP Cashout' }
  ],
  customCashoutRules: [
    {
      title: '3x Minimum Deposit Multiplier',
      description: 'Deposits between $5.00 and $50.00 require a minimum 3x multiplier to cash out (e.g. $5 deposit requires minimum $15 cashout, $50 deposit requires minimum $150 cashout).'
    },
    {
      title: 'Zero Maximum Caps on Real Deposits',
      description: 'There are strictly NO maximum cashout limits on deposits. You can withdraw 100% of your winnings once your minimum session multiplier is achieved.'
    },
    {
      title: 'Freeplay Cashout Limit & Hold Balance',
      description: 'Freeplay ($3 Signup) allows a maximum cashout of $30.00. Excess balance remains on hold and is unlocked upon a $10.00 deposit.'
    }
  ],
  // Withdrawal form proof requirements (Super Admin toggles)
  withdrawRequireGameScreenshot: false,
  withdrawRequireTagQrScreenshot: false,

  // Christmas season (lobby + login theme)
  christmasActive: true,
  christmasLoginBgUrl: '/christmas_login_hero.jpg',
  christmasHeroImage: '/christmas_casino_hero.jpg',
  christmasOffers: [
    { id: 1, name: 'Santa Surprise', percent: 120, icon: '🎅', image: '/christmas_offer_santa.jpg' },
    { id: 2, name: 'North Pole Reload', percent: 100, icon: '🎁', image: '/christmas_offer_gift.jpg' },
    { id: 3, name: 'Snowfall Jackpot', percent: 150, icon: '⭐', image: '/christmas_offer_jackpot.jpg' }
  ],

  // Landing Page Texts
  landingWelcome: 'WELCOME TO WINNING HEAVEN',
  landingGrab: 'Celestial Vegas Casino & Instant Cashouts',
  landingQuickSignup: 'Quick signup',
  landingSignupWithGoogle: 'Sign up with Google',
  landingOrCreate: 'or create account with email',
  landingMessengerWarning: 'Google sign-in is not supported inside Messenger. Please open this page in Chrome or Safari.',

  // Lobby Homepage Hero & Freeplay Texts
  lobbyHeroPromo: 'GET 300% SIGNUP BONUS ON YOUR FIRST DEPOSIT',
  lobbyTrustBadge1: 'Instant Withdrawals',
  lobbyTrustBadge2: 'Secure & Safe',
  lobbyTrustBadge3: 'Trusted by 1B+ Players',
  lobbyFreeplayValue: '$3',
  lobbyFreeplayLabel: 'FREEPLAY',
  lobbyFreeplayCondition: 'ON SIGNUP!',
  lobbyBullet1Title: 'PLAY',
  lobbyBullet1Desc: 'Explore exciting games',
  lobbyBullet2Title: 'WIN',
  lobbyBullet2Desc: 'Win real rewards',
  lobbyBullet3Title: 'CASH OUT',
  lobbyBullet3Desc: 'Fast withdrawals',
  lobbyFreeplayClaimBtn: 'CLAIM FREEPLAY NOW',
  lobbyHeroSideImage: '/lobby-app-download-promo.png',
  lobbyHeroSideImageAlt: 'Download mobile app and get $3 freeplay',
  lobbyHeroSideEnabled: true,

  // Marquee Cards
  marqueePayouts: [
    { name: 'Elizabeth Audrey', amount: '$208.00', time: '1 hour ago', color: 'av-purple', init: 'EA' },
    { name: 'Jamie', amount: '$30.00', time: '1 hour ago', color: 'av-blue', init: 'JM' },
    { name: 'Angel', amount: '$90.00', time: '1 hour ago', color: 'av-green', init: 'AN' },
    { name: 'Ashley', amount: '$45.00', time: '1 hour ago', color: 'av-orange', init: 'AS' },
    { name: 'Ryan G.', amount: '$420.00', time: '2 hours ago', color: 'av-red', init: 'RG' },
    { name: 'Michael S.', amount: '$150.00', time: '2 hours ago', color: 'av-purple', init: 'MS' }
  ],

  // Accordion cashout rules
  cashoutRules: [
    { title: '1. Account Verification', description: 'Before requesting your first cashout, your email must be verified. Go to customer support if you need assistance updating details.' },
    { title: '2. Playthrough Requirements', description: 'Sign-up bonuses and deposit match values carry a standard 1x playthrough requirement before funds are eligible for withdrawal requests.' },
    { title: '3. Minimum & Maximum Cashouts', description: 'The minimum cashout limit is $5. Daily maximum cashouts are capped at $5,000 for standard players. Support can raise limits for VIP accounts.' },
    { title: '4. Payout Duration', description: 'Withdrawal requests are processed instantly or within 10-15 minutes on average via digital wallets.' }
  ],
  proofScreenshots: [],
  lobbyCashoutTrustItems: [
    { icon: 'fa-shield-halved', title: '100% SECURE', description: 'Your data is always protected' },
    { icon: 'fa-circle-check', title: 'FAIR PLAY', description: 'Provably fair and transparent' },
    { icon: 'fa-bolt', title: 'INSTANT WITHDRAWALS', description: 'Get your winnings instantly' },
    { icon: 'fa-headset', title: '24/7 SUPPORT', description: 'Always here to help you' }
  ],

  // Info / Contact page (Super Admin editable)
  infoPageEnabled: true,
  infoShowOnAuth: true,
  infoShowOnLobby: true,
  infoTagline: 'CELESTIAL CASINO. INSTANT CASHOUTS.',
  infoLead:
    'Official channels for updates, community, and player support. Reach us anytime — we\'re here to help you win big.',
  infoSupportNote:
    'For account help, deposits, or withdrawals, email support and our team will get back to you.',
  infoInstagramEnabled: true,
  infoInstagramLabel: 'Instagram',
  infoInstagramHandle: '@winningheaven_casino',
  infoInstagramUrl: 'https://www.instagram.com/winningheaven_casino',
  infoTelegramEnabled: true,
  infoTelegramLabel: 'Telegram',
  infoTelegramHandle: 't.me/winningheaven_casino',
  infoTelegramUrl: 'https://t.me/winningheaven_casino',
  infoFacebookEnabled: true,
  infoFacebookLabel: 'Facebook',
  infoFacebookHandle: 'Winning Heaven',
  infoFacebookUrl: 'https://www.facebook.com/winningheaven',
  infoWhatsappEnabled: true,
  infoWhatsappLabel: 'WhatsApp',
  infoWhatsappHandle: '+1 929 630 8553',
  infoWhatsappUrl: 'https://wa.me/19296308553',
  infoEmailEnabled: true,
  infoEmailLabel: 'Email Support',
  infoEmailHandle: 'support@winningheaven.com',
  infoEmailUrl: 'mailto:support@winningheaven.com'
};

// GET Frontend Settings (optional ?distributorId= for distributor player overrides)
export async function GET(req) {
  try {
  const { searchParams } = new URL(req.url);
  const distributorId = String(searchParams.get('distributorId') || '').trim();

    const db = await getDb();
    const settingsCollection = db.collection('settings');

    if (!distributorId) {
      const cachedSettings = cache.get('frontend_settings_all');
      if (cachedSettings) {
        return NextResponse.json({ success: true, settings: cachedSettings });
      }
    }

    let settings = await settingsCollection.findOne({ id: 'frontend_settings' });

    if (!settings) {
      settings = { ...DEFAULT_SETTINGS };
      await settingsCollection.insertOne(settings);
    } else {
      // Merge new schema keys dynamically if missing
      let hasMissing = false;
      const keys = Object.keys(DEFAULT_SETTINGS);
      for (const key of keys) {
        if (settings[key] === undefined) {
          settings[key] = DEFAULT_SETTINGS[key];
          hasMissing = true;
        }
      }
      if (hasMissing) {
        await settingsCollection.updateOne({ id: 'frontend_settings' }, { $set: settings });
      }
    }

    const merged = distributorId
      ? await loadMergedFrontendSettings(db, distributorId)
      : { ...settings };

    const publicSettings = {
      ...merged,
      notificationSoundUrl: typeof merged.notificationSoundUrl === 'string' && merged.notificationSoundUrl.startsWith('data:')
        ? `/api/settings/audio?v=${merged.notificationSoundUrl.length}`
        : (merged.notificationSoundUrl || DEFAULT_SETTINGS.notificationSoundUrl)
    };

    if (!distributorId) {
      cache.set('frontend_settings_all', publicSettings, 60);
    }
    return NextResponse.json({ success: true, settings: publicSettings });
  } catch (err) {
    console.error('Fetch Frontend Settings API Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}

// PUT Update Frontend Settings (Main Boss / Super Admin only)
export async function PUT(req) {
  try {
    const body = await req.json();
    const db = await getDb();
    const auth = readStaffAuthFromBody(body);
    const access = await requireStaffPortalAccess(db, auth, { superAdminOnly: true });
    if (!access.ok) return authFailureResponse(access);

    const settingsCollection = db.collection('settings');

    const updateFields = {};
    const allowedKeys = Object.keys(DEFAULT_SETTINGS).filter(k => k !== 'id');

    for (const key of allowedKeys) {
      if (body[key] !== undefined) {
        if (typeof DEFAULT_SETTINGS[key] === 'boolean') {
          updateFields[key] = Boolean(body[key]);
        } else if (typeof DEFAULT_SETTINGS[key] === 'number') {
          updateFields[key] = Number(body[key]);
        } else {
          updateFields[key] = body[key];
        }
      }
    }

    // Keep auth/logo data-URLs under Mongo / nginx limits
    if (typeof updateFields.loginBgUrl === 'string' && updateFields.loginBgUrl.startsWith('data:')) {
      updateFields.loginBgUrl = await compressDataUrlIfNeeded(updateFields.loginBgUrl, {
        maxChars: 350_000,
        maxSize: 1280,
        quality: 70
      });
    }
    if (typeof updateFields.logoUrl === 'string' && updateFields.logoUrl.startsWith('data:')) {
      updateFields.logoUrl = await compressDataUrlIfNeeded(updateFields.logoUrl, {
        maxChars: 180_000,
        maxSize: 512,
        quality: 75
      });
    }
    if (typeof updateFields.notificationSoundUrl === 'string' && updateFields.notificationSoundUrl.startsWith('/api/settings/audio')) {
      delete updateFields.notificationSoundUrl;
    }

    await settingsCollection.updateOne(
      { id: 'frontend_settings' },
      { $set: updateFields },
      { upsert: true }
    );

    const syncToGlobal = {};
    if (updateFields.firstDepositBonus !== undefined) syncToGlobal.firstDepositBonus = Number(updateFields.firstDepositBonus);
    if (updateFields.freeplayMinWithdraw !== undefined) syncToGlobal.freeplayMinWithdraw = Number(updateFields.freeplayMinWithdraw);
    if (updateFields.defaultMinWithdraw !== undefined) syncToGlobal.defaultMinWithdraw = Number(updateFields.defaultMinWithdraw);
    if (updateFields.withdrawTier1Multiplier !== undefined) syncToGlobal.withdrawTier1Multiplier = Number(updateFields.withdrawTier1Multiplier);
    if (updateFields.withdrawTier2Multiplier !== undefined) syncToGlobal.withdrawTier2Multiplier = Number(updateFields.withdrawTier2Multiplier);
    if (updateFields.withdrawTier1MinDeposit !== undefined) syncToGlobal.withdrawTier1MinDeposit = Number(updateFields.withdrawTier1MinDeposit);
    if (updateFields.withdrawTier1MaxDeposit !== undefined) syncToGlobal.withdrawTier1MaxDeposit = Number(updateFields.withdrawTier1MaxDeposit);
    if (updateFields.withdrawTier1Basis !== undefined) syncToGlobal.withdrawTier1Basis = String(updateFields.withdrawTier1Basis);
    if (updateFields.withdrawTier2Basis !== undefined) syncToGlobal.withdrawTier2Basis = String(updateFields.withdrawTier2Basis);
    if (updateFields.withdrawCalculationBasis !== undefined) syncToGlobal.withdrawCalculationBasis = String(updateFields.withdrawCalculationBasis);

    if (Object.keys(syncToGlobal).length > 0) {
      await settingsCollection.updateOne(
        { id: 'global_settings' },
        { $set: syncToGlobal },
        { upsert: true }
      );
      cache.del('settings_all');
      cache.del('global_settings');
      cache.del('admin_stats');
    }

    // Invalidate cache
    cache.del('frontend_settings_all');
    cache.del('notification_audio_binary');

    return NextResponse.json({ success: true, message: 'Frontend settings updated successfully!' });
  } catch (err) {
    console.error('Update Frontend Settings API Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}
