import { MongoClient } from 'mongodb';
import { buildSeedUsers } from './adminEnv';
import { getEffectiveStaffSessionEpoch } from './staffSessionEpoch';

// MongoDB Atlas is the only database source; no local-data fallback.

const MONGODB_URI = process.env.MONGODB_URI;

// Default initial data for seeding
const DEFAULT_SEEDS = {
  users: [],
  games: [
    { id: '1', title: 'JUWA', badge: 'hot', image: 'game_juwa.png', link: 'https://play.juwa.org/' },
    { id: '2', title: 'GAMEVAULT', badge: 'hot', image: 'game_gamevault.png', link: 'https://play.gamevault.com/' },
    { id: '3', title: 'VEGAS SWEEPS', badge: 'hot', image: 'game_vegassweeps.png', link: 'https://play.vegassweeps.com/' },
    { id: '4', title: 'ULTRAPANDA', badge: 'none', image: '/casino_vip_hero.jpg', link: 'https://play.ultrapanda.com/' },
    { id: '5', title: 'BLUE DRAGON', badge: 'none', image: '/winning_heaven_banner.png', link: 'https://play.bluedragon.com/' },
    { id: '6', title: 'FIREKIRIN', badge: 'none', image: '/heavenly_lobby_bg.png', link: 'https://play.firekirin.com/' }
  ],
  gateways: [
    {
      id: '1',
      name: 'Chime',
      subtitle: 'Fast bank transfer',
      tag: '$Autumn-King-34',
      phone: '3239902704',
      theme: 'chime',
      qrImage: 'https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=ChimeTag-Autumn-King-34'
    },
    {
      id: '2',
      name: 'Cash App',
      subtitle: 'Pay using your Cash App',
      tag: '$Autumn-King-34',
      phone: '3239902704',
      theme: 'cashapp',
      redirectUrl: 'https://cash.app/$Autumn-King-34/{amount}',
      qrImage: 'https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=CashApp-Autumn-King-34'
    },
    {
      id: '4',
      name: 'Stripe',
      subtitle: 'Pay securely with card via Stripe',
      tag: 'stripe-checkout',
      phone: 'Card payment',
      theme: 'stripe',
      redirectUrl: '',
      qrImage: 'https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=Stripe-Checkout'
    },
    {
      id: '3',
      name: 'Crypto',
      subtitle: 'Pay using USDT / crypto wallet',
      tag: '0x71C568971B9c7e73238971a153b8971a153b8971',
      phone: 'USDT (TRC20)',
      theme: 'crypto',
      qrImage: 'https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=USDT-0x71C568971B9c7e73238971a153b8971a153b8971'
    }
  ],
  accountRequests: [],
  gameAccounts: [],
  transactions: []
};

const isAtlas = MONGODB_URI && (MONGODB_URI.startsWith('mongodb+srv://') || MONGODB_URI.includes('ssl=true') || MONGODB_URI.includes('tls=true'));

const clientOptions = {
  maxPoolSize: 20,
  minPoolSize: 2,
  maxIdleTimeMS: 45000,
  connectTimeoutMS: 20000,
  serverSelectionTimeoutMS: 15000,
  socketTimeoutMS: 45000,
  heartbeatFrequencyMS: 10000,
  retryWrites: true,
  retryReads: true,
  ...(isAtlas ? {
    tls: true,
    tlsAllowInvalidCertificates: true,
    tlsAllowInvalidHostnames: true
  } : {})
};

let clientPromise;
let cachedDb;
let databaseReadyPromise;

function createClientPromise() {
  if (!MONGODB_URI) {
    throw new Error('MONGODB_URI is not configured. Local database fallback has been removed.');
  }

  const client = new MongoClient(MONGODB_URI, clientOptions);
  return client.connect();
}

function getClientPromise() {
  if (!global._mongoClientPromise) {
    global._mongoClientPromise = createClientPromise();
  }
  return global._mongoClientPromise;
}

async function safeCreateIndex(collection, keys, options) {
  try {
    await collection.createIndex(keys, options);
  } catch (err) {
    if (err?.code === 85 || err?.codeName === 'IndexOptionsConflict') {
      console.warn(
        `[mongo] IndexOptionsConflict on ${collection.collectionName}, keeping existing index:`,
        JSON.stringify(keys)
      );
      return;
    }
    throw err;
  }
}

// Seed empty collections once; ensure indexes at most once per process (cold starts stay fast).
async function ensureIndexes(db) {
  const idx = (name, keys, options) => safeCreateIndex(db.collection(name), keys, options);

  await idx('users', { email: 1 }, { unique: true });
  await idx('users', { referredBy: 1 });
  await idx('users', { referralCode: 1 });
  await idx('users', { distributorId: 1, role: 1 });
  await idx('users', { agentCode: 1, role: 1 });

  await idx('transactions', { id: 1 }, { unique: true });
  await idx('transactions', { userEmail: 1 });
  await idx('transactions', { status: 1 });
  await idx('transactions', { type: 1 });
  await idx('transactions', { userEmail: 1, type: 1, status: 1 });
  await idx('transactions', { distributorId: 1, status: 1, type: 1 });
  await idx('transactions', { status: 1, type: 1, date: -1 });
  await idx('transactions', { date: -1 });
  await idx('transactions', { status: 1, type: 1, gateway: 1 });

  await idx('distributors', { id: 1 }, { unique: true });
  await idx('distributors', { type: 1 });
  await idx('distributors', { email: 1 });

  await idx('agents', { agentCode: 1 });
  await idx('agents', { parentAgentCode: 1 });
  await idx('agents', { email: 1 });

  await idx('accountRequests', { distributorId: 1, status: 1 });
  await idx('accountRequests', { id: 1 }, { unique: true });
  await idx('accountRequests', { userEmail: 1 });
  await idx('accountRequests', { status: 1 });
  await idx('accountRequests', { status: 1, createdAt: -1 });
  await idx('accountRequests', { status: 1, distributorType: 1, createdAt: -1 });

  await idx('coinsNotifications', { distributorId: 1, status: 1 });
  await idx('coinsNotifications', { id: 1 }, { unique: true });
  await idx(
    'coinsNotifications',
    { transactionId: 1 },
    {
      unique: true,
      partialFilterExpression: { transactionId: { $type: 'string' } }
    }
  );
  await idx('coinsNotifications', { userEmail: 1 });
  await idx('coinsNotifications', { status: 1 });
  await idx('coinsNotifications', { timestamp: -1 });
  await idx('coinsNotifications', { status: 1, timestamp: -1 });

  await idx('campaignRequests', { status: 1, createdAt: -1 });

  await idx('supportMessages', { distributorId: 1, read: 1, senderType: 1 });
  await idx('supportMessages', { userEmail: 1, timestamp: -1 });
  await idx('supportMessages', { timestamp: 1 });
  await idx('supportMessages', { senderType: 1, read: 1, distributorType: 1 });

  await idx('gameAccounts', { userEmail: 1 });
  await idx('gameAccounts', { gameTitle: 1 });
  await idx('gameAccounts', { userEmail: 1, gameTitle: 1 });

  await idx('pushSubscriptions', { endpoint: 1 }, { unique: true });
  await idx('pushSubscriptions', { userEmail: 1 });
  await idx('pushSubscriptions', { audience: 1, distributorId: 1 });

  await idx('games', { id: 1 }, { unique: true });
  await idx('gateways', { id: 1 }, { unique: true });
}

async function seedRealMongo(db) {
  try {
    const collections = await db.listCollections().toArray();
    const names = collections.map((collection) => collection.name);

    const seeds = {
      ...DEFAULT_SEEDS,
      users: buildSeedUsers()
    };

    for (const [key, value] of Object.entries(seeds)) {
      if (!names.includes(key) || (await db.collection(key).countDocuments()) === 0) {
        if (value.length > 0) {
          await db.collection(key).insertMany(value);
          console.log(`[Seed Database] Populated ${key} with defaults in MongoDB Atlas.`);
        }
      }
    }

    if (!global._mongoIndexesEnsured) {
      global._mongoIndexesEnsured = true;
      ensureIndexes(db)
        .then(() => console.log('[Seed Database] Database indexes verified and ensured in MongoDB Atlas.'))
        .catch((err) => console.error('Failed to create indexes in background:', err));
    }
  } catch (err) {
    console.error('Failed to seed real MongoDB or create indexes:', err);
  }
}

export async function getDb() {
  if (cachedDb) {
    return cachedDb;
  }

  try {
    const mongoClient = await getClientPromise();
    const db = mongoClient.db();

    if (!databaseReadyPromise) {
      databaseReadyPromise = seedRealMongo(db);
    }
    await databaseReadyPromise;

    cachedDb = db;

    if (!global._staffSessionEpochBootSynced) {
      global._staffSessionEpochBootSynced = true;
      getEffectiveStaffSessionEpoch(db).catch((e) =>
        console.warn('[staffSessionEpoch] boot sync failed:', e?.message || e)
      );
    }

    return db;
  } catch (err) {
    // Do not permanently cache a rejected connection. A later request can retry
    // after Atlas network access or connectivity is corrected.
    clientPromise = undefined;
    databaseReadyPromise = undefined;
    global._mongoClientPromise = undefined;
    cachedDb = undefined;

    console.error('MongoDB connection failed:', err);
    throw err;
  }
}

export function resetMongoConnection() {
  clientPromise = undefined;
  databaseReadyPromise = undefined;
  global._mongoClientPromise = undefined;
  cachedDb = undefined;
}
