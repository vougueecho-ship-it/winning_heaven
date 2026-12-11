import { getAdminPortalBasePath, shouldBlockLegacyAdminUrl } from '../lib/adminPortalPath';

export default function robots() {
  const baseUrl = 'https://winningheaven.com';
  const secretAdmin = getAdminPortalBasePath();

  const disallow = [
          secretAdmin,
          `${secretAdmin}/`,
          '/blog-admin',
          '/blog-admin/',
          '/boss',
          '/boss/',
          '/finance',
          '/finance/',
          '/operations',
          '/operations/',
          '/distributor',
          '/distributor/',
          '/coins-staff',
          '/coins-staff/',
          '/support-staff',
          '/support-staff/',
          '/api/',
          '/auth',
          '/auth/'
  ];

  if (shouldBlockLegacyAdminUrl()) {
    disallow.push('/admin', '/admin/');
  }

  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow
      }
    ],
    sitemap: `${baseUrl}/sitemap.xml`
  };
}
