import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';

const PREFIX = 'scrypt1';

export function hashPassword(plain) {
  const password = String(plain || '');
  if (!password) return '';
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${PREFIX}$${salt}$${derived}`;
}

export function verifyPassword(plain, stored) {
  const password = String(plain || '');
  const value = String(stored || '');
  if (!password || !value) return false;

  if (!value.startsWith(`${PREFIX}$`)) {
    return value === password;
  }

  const parts = value.split('$');
  if (parts.length !== 3) return false;
  const salt = parts[1];
  const expected = parts[2];
  const derived = scryptSync(password, salt, 64);
  let expectedBuf;
  try {
    expectedBuf = Buffer.from(expected, 'hex');
  } catch {
    return false;
  }
  if (derived.length !== expectedBuf.length) return false;
  return timingSafeEqual(derived, expectedBuf);
}

export function passwordNeedsRehash(stored) {
  return !String(stored || '').startsWith(`${PREFIX}$`);
}