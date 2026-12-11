import { hashPassword, passwordNeedsRehash, verifyPassword } from './passwordAuth';

export async function findAndVerifyUserPassword(usersCollection, email, password) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  const user = await usersCollection.findOne({ email: cleanEmail });
  if (!user) return null;
  if (!verifyPassword(String(password || ''), user.password)) return null;
  return user;
}

export async function upgradeUserPasswordHashIfNeeded(usersCollection, user, plainPassword) {
  if (!user?._id || !passwordNeedsRehash(user.password)) return;
  await usersCollection.updateOne(
    { _id: user._id },
    { $set: { password: hashPassword(plainPassword) } }
  );
}

export async function findAndVerifyDocPassword(collection, email, password) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  const doc = await collection.findOne({ email: cleanEmail });
  if (!doc) return null;
  if (!verifyPassword(String(password || ''), doc.password)) return null;
  return doc;
}

export async function upgradeDocPasswordHashIfNeeded(collection, doc, plainPassword) {
  if (!doc?._id || !passwordNeedsRehash(doc.password)) return;
  await collection.updateOne(
    { _id: doc._id },
    { $set: { password: hashPassword(plainPassword) } }
  );
}