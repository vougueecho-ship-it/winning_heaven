import { NextResponse } from 'next/server';
import { getDb } from '../../../../lib/mongodb';
import { notifyUserAsync } from '../../../../lib/userAlertService';
import {
  authFailureResponse,
  readStaffAuthFromBody,
  requireStaffPortalAccess
} from '../../../../lib/staffApiAuth';
import { hashPassword } from '../../../../lib/passwordAuth';

export async function POST(req) {
  try {
    const body = await req.json();
    const { name, email, referredBy, password } = body;

    if (!name || !email) {
      return NextResponse.json(
        { success: false, message: 'Full name and Email are required.' },
        { status: 400 }
      );
    }

    const db = await getDb();
    const auth = readStaffAuthFromBody(body);
    const access = await requireStaffPortalAccess(db, auth);
    if (!access.ok) return authFailureResponse(access);

    const cleanEmail = email.toLowerCase().trim();
    const usersCollection = db.collection('users');

    const existingUser = await usersCollection.findOne({ email: cleanEmail });
    if (existingUser) {
      return NextResponse.json(
        { success: false, message: `Account with email "${cleanEmail}" is already registered.` },
        { status: 400 }
      );
    }

    let resolvedReferrer = '';
    let inheritedDistributorId = '';
    if (referredBy && referredBy.trim() !== '') {
      const trimmedRef = referredBy.trim();
      const referrer = await usersCollection.findOne({
        $or: [{ email: trimmedRef.toLowerCase() }, { referralCode: trimmedRef.toUpperCase() }]
      });
      if (referrer) {
        resolvedReferrer = referrer.email;
        if (referrer.distributorId) {
          inheritedDistributorId = referrer.distributorId;
        }
      } else {
        resolvedReferrer = trimmedRef;
      }
    }

    const tempPassword = password && password.trim() ? password.trim() : Math.random().toString(36).substring(2, 10);
    const uniqueReferral = Math.random().toString(36).substring(2, 7).toUpperCase();

    const newUser = {
      name: name.trim(),
      email: cleanEmail,
      password: hashPassword(tempPassword),
      role: 'user',
      coins: 0,
      referralCode: uniqueReferral,
      referredBy: resolvedReferrer,
      distributorId: inheritedDistributorId,
      createdAt: new Date().toISOString()
    };

    await usersCollection.insertOne(newUser);

    notifyUserAsync(db, {
      userEmail: cleanEmail,
      title: 'Welcome to Winning Heaven! 🎰',
      message: `Your account has been created by administration! Temporary password: ${tempPassword}. Log in now to play.`,
      type: 'account_created',
      url: '/lobby',
      details: [
        { label: 'Full Name', value: name.trim() },
        { label: 'Account Email', value: cleanEmail },
        { label: 'Temporary Password', value: tempPassword },
        { label: 'Status', value: 'Active Player' }
      ],
      actionButton: { text: 'LOG IN & PLAY', url: '/lobby' }
    });

    return NextResponse.json({
      success: true,
      message: 'Player registered successfully!',
      player: {
        name: newUser.name,
        email: newUser.email,
        password: tempPassword,
        referralCode: newUser.referralCode
      }
    });
  } catch (err) {
    console.error('Manual Player Creation Error:', err);
    return NextResponse.json(
      { success: false, message: 'Server error: ' + err.message },
      { status: 500 }
    );
  }
}