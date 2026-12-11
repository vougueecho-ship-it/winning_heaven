import { NextResponse } from 'next/server';
import { getDb } from '../../../../lib/mongodb';
import { getEffectiveStaffSessionEpoch } from '../../../../lib/staffSessionEpoch';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/** Current staff session epoch (changes when ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_SESSION_VERSION change). */
export async function GET() {
  try {
    const db = await getDb();
    const epoch = await getEffectiveStaffSessionEpoch(db);
    return NextResponse.json(
      { success: true, epoch },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          Pragma: 'no-cache'
        }
      }
    );
  } catch (err) {
    console.error('staff-session-epoch error:', err);
    return NextResponse.json({ success: false, epoch: '' }, { status: 500 });
  }
}