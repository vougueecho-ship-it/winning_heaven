import { NextResponse } from 'next/server';
import {
  envAdminLoginConfigured,
  getAdminEmail,
  getAdminPassword,
  getBlogAdminEmail,
  getBlogAdminPassword
} from '../../../../../lib/adminEnv';

export async function POST(request) {
  try {
    const { email, password } = await request.json();

    const cleanEmail = String(email || '').toLowerCase().trim();
    const cleanPass = String(password || '').trim();

    const blogEmail = getBlogAdminEmail();
    const blogPassword = getBlogAdminPassword();
    const masterEmail = getAdminEmail();
    const masterPassword = getAdminPassword();

    const isBlogAdmin =
      blogEmail && blogPassword && cleanEmail === blogEmail && cleanPass === blogPassword;
    const isMasterAdmin =
      envAdminLoginConfigured() && cleanEmail === masterEmail && cleanPass === masterPassword;

    if (isBlogAdmin || isMasterAdmin) {
      return NextResponse.json({
        success: true,
        message: 'Blog Admin authentication successful!',
        user: {
          email: cleanEmail,
          role: 'blog_admin',
          name: isMasterAdmin ? 'Master Admin' : 'Blog Editor',
          token: `blog_token_${Date.now()}`
        }
      });
    }

    return NextResponse.json(
      { success: false, message: 'Invalid Blog Admin credentials.' },
      { status: 401 }
    );
  } catch (err) {
    console.error('Blog Admin login error:', err);
    return NextResponse.json(
      { success: false, message: 'Authentication failed due to server error.' },
      { status: 500 }
    );
  }
}
