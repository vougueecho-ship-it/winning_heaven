import type { CapacitorConfig } from '@capacitor/cli';
import { DEFAULT_ADMIN_PORTAL_SLUG } from './src/lib/adminPortalPath.js';

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://winningheaven.com').replace(
  /\/$/,
  ''
);
const adminPortalSlug =
  process.env.NEXT_PUBLIC_ADMIN_PORTAL_PATH ||
  process.env.ADMIN_PORTAL_PATH ||
  DEFAULT_ADMIN_PORTAL_SLUG;

/**
 * Staff-only native app ("Winning Heaven Portal").
 * Separate from the player APK (android/ + capacitor.config.ts) — never sync this
 * config into the player android/ folder.
 */
const config: CapacitorConfig = {
  appId: 'com.winningheaven.portal',
  appName: 'Winning Heaven Portal',
  webDir: 'capacitor-shell',
  appendUserAgent: ' WinningHeavenPortalNative/1.2',
  backgroundColor: '#080a11',
  android: {
    path: 'android-portal'
  },
  server: {
    // Staff HQ entry — must match ADMIN_PORTAL_PATH / NEXT_PUBLIC_ADMIN_PORTAL_PATH on the server.
    url: `${siteUrl}/${adminPortalSlug}`,
    cleartext: false,
    androidScheme: 'https',
    allowNavigation: ['winningheaven.com', '*.winningheaven.com'],
    errorPath: 'offline.html'
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 400,
      launchAutoHide: true,
      backgroundColor: '#080a11',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      // Immersive/fullscreen splash leaves content under the status bar on Android.
      splashFullScreen: false,
      splashImmersive: false
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#080a11',
      overlaysWebView: false
    }
  }
};

export default config;
