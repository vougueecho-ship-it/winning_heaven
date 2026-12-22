import { getAdminPortalSlug } from './src/lib/adminPortalPath.js';

/** @type {import('next').NextConfig} */
const nextConfig = {
  compress: true,
  poweredByHeader: false,
  reactStrictMode: false,
  serverExternalPackages: ['geoip-lite'],
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      // 1. Optimized caching for static images, audio, and font files
      {
        source: '/:path*.(ico|png|jpg|jpeg|svg|webp|mp3|wav|ogg|woff|woff2|ttf)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' },
        ],
      },
      {
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        source: '/manifest.json',
        headers: [
          { key: 'Content-Type', value: 'application/manifest+json' },
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
      {
        source: '/downloads/:path*',
        headers: [
          { key: 'Content-Disposition', value: 'attachment' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
      // 3. Prevent Hostinger CDN / Cloudflare edge from serving stale dynamic HTML pages
      {
        source: '/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, max-age=0, must-revalidate' },
          { key: 'Pragma', value: 'no-cache' },
          { key: 'Expires', value: '0' },
        ],
      },
    ];
  },
  async rewrites() {
    const slug = getAdminPortalSlug();
    const rules = [
      // Legacy landing path only — all other routes use real App Router pages
      {
        source: '/agent-player-login',
        destination: '/',
      },
    ];
    if (slug !== 'admin') {
      rules.unshift(
        { source: `/${slug}/:path*`, destination: '/admin/:path*' },
        { source: `/${slug}`, destination: '/admin' }
      );
    }
    return rules;
  },
  async redirects() {
    const slug = getAdminPortalSlug();
    const rules = [
      {
        source: '/auth/google',
        destination: '/login',
        permanent: false,
      },
    ];
    if (slug !== 'admin') {
      rules.unshift(
        { source: '/admin/:path*', destination: '/', permanent: false },
        { source: '/admin', destination: '/', permanent: false }
      );
    }
    return rules;
  }
};

export default nextConfig;
