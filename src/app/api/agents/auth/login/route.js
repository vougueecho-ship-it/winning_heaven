import { NextResponse } from 'next/server';
import { getDb } from '../../../../../lib/mongodb';
import { findAndVerifyDocPassword, upgradeDocPasswordHashIfNeeded } from '../../../../../lib/loginCredentials';
import { enrichSessionPayload } from '../../../../../lib/sessionTokens';

export async function POST(req) {
  try {
    const { email, password } = await req.json();

    if (!email || !password) {
      return NextResponse.json({ success: false, message: 'Email and password are required.' }, { status: 400 });
    }

    const db = await getDb();
    const agentsCollection = db.collection('agents');

    const cleanEmail = email.toLowerCase().trim();
    const agent = await findAndVerifyDocPassword(agentsCollection, cleanEmail, password);
    if (!agent) {
      return NextResponse.json({ success: false, message: 'Invalid email or password.' }, { status: 401 });
    }

    await upgradeDocPasswordHashIfNeeded(agentsCollection, agent, password);

    const agentPayload = await enrichSessionPayload(db, {
      id: agent.id,
      name: agent.name,
      email: agent.email,
      role: 'agent',
      agentCode: agent.agentCode,
      commissionRate: agent.commissionRate || 0,
      accountType: agent.accountType || (agent.agentCode?.startsWith('SUB') ? 'sub-distributor' : 'agent'),
      displayRole: agent.role || (agent.agentCode?.startsWith('SUB') ? 'Sub-Distributor' : 'Agent'),
      status: agent.status || 'ACTIVE',
      parentAgentCode: agent.parentAgentCode || ''
    });

    return NextResponse.json({
      success: true,
      message: 'Agent authenticated successfully!',
      agent: agentPayload
    });
  } catch (err) {
    console.error('Agent Login API Error:', err);
    return NextResponse.json({ success: false, message: 'Server error: ' + err.message }, { status: 500 });
  }
}
