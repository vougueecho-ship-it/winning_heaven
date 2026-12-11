import { getAdminPortalBasePath, toPublicAdminPortalPath } from './adminPortalPath';

function urlBase64ToUint8Array(value) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
}

let nativeActionListenerReady = false;

function isPortalNative() {
  if (typeof window === 'undefined') return false;
  return /WinningHeavenPortalNative/i.test(navigator.userAgent || '');
}

function isDistributorNative() {
  if (typeof window === 'undefined') return false;
  return /WinningHeavenDistributorNative/i.test(navigator.userAgent || '');
}

function isNativePlatform() {
  if (typeof window === 'undefined') return false;
  if (window.Capacitor?.isNativePlatform?.() === true) return true;
  // Capacitor WebView UA markers (player / staff Portal / distributor APKs).
  return /WinningHeavenNative|WinningHeavenPortalNative|WinningHeavenDistributorNative/i.test(
    navigator.userAgent || ''
  );
}

export function isIosDevice() {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1)
  );
}

export function isAndroidDevice() {
  if (typeof window === 'undefined') return false;
  return /Android/i.test(window.navigator.userAgent || '');
}

export function isStandaloneDisplay() {
  if (typeof window === 'undefined') return false;
  if (isNativePlatform()) return true;
  try {
    if (window.navigator.standalone === true) return true;
  } catch {
    /* ignore */
  }
  try {
    if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
    if (window.matchMedia?.('(display-mode: fullscreen)').matches) return true;
    if (window.matchMedia?.('(display-mode: minimal-ui)').matches) return true;
  } catch {
    /* ignore */
  }
  return false;
}

export function supportsWebPush() {
  if (isNativePlatform()) return true;
  // iOS only exposes PushManager after the site is added to the Home Screen
  // and opened from that icon (standalone). Asking earlier always fails.
  if (isIosDevice() && !isStandaloneDisplay()) return false;
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

/** UI helper: should we show an Enable Lock Screen banner? */
export function getWebPushPromptState() {
  if (typeof window === 'undefined') {
    return { show: false, reason: 'ssr' };
  }
  if (isNativePlatform()) {
    return { show: false, reason: 'native' };
  }
  if (isIosDevice() && !isStandaloneDisplay()) {
    return { show: true, reason: 'ios-needs-homescreen', canEnable: false };
  }
  if (!supportsWebPush()) {
    return { show: false, reason: 'unsupported' };
  }
  const permission = typeof Notification !== 'undefined' ? Notification.permission : 'default';
  if (permission === 'granted') {
    return { show: false, reason: 'granted', canEnable: false, permission };
  }
  if (permission === 'denied') {
    return { show: true, reason: 'denied', canEnable: false, permission };
  }
  return { show: true, reason: 'prompt', canEnable: true, permission: permission || 'default' };
}

function detectClientKind() {
  if (isNativePlatform()) return 'native';
  if (isIosDevice()) return isStandaloneDisplay() ? 'ios-pwa' : 'ios-browser';
  if (isAndroidDevice()) return isStandaloneDisplay() ? 'android-pwa' : 'android-chrome';
  return 'desktop';
}

export async function getExistingPushSubscription() {
  if (isNativePlatform()) return null;
  if (!supportsWebPush()) return null;
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

async function subscribeToNativePush(userEmail, { audience = 'player', distributorId = '' } = {}) {
  // Access the native plugin through the runtime bridge instead of a static
  // import so the web build never hard-depends on @capacitor/push-notifications.
  const Capacitor = typeof window !== 'undefined' ? window.Capacitor : null;
  const PushNotifications = Capacitor?.Plugins?.PushNotifications;
  if (!PushNotifications) {
    throw new Error('Native push is not available on this build.');
  }

  let permission = await PushNotifications.checkPermissions();
  if (permission.receive === 'prompt') {
    permission = await PushNotifications.requestPermissions();
  }
  if (permission.receive !== 'granted') {
    throw new Error('Notification permission was not allowed.');
  }

  const resolvedAudience = audience === 'distributor' || isDistributorNative()
    ? 'distributor'
    : audience === 'staff' || isPortalNative()
      ? 'staff'
      : 'player';
  const channelId =
    resolvedAudience === 'distributor'
      ? 'winning_heaven_distributor_alerts'
      : resolvedAudience === 'staff'
        ? 'winning_heaven_portal_alerts'
        : 'winning_heaven_promotions';
  const channelName =
    resolvedAudience === 'distributor'
      ? 'Distributor Alerts'
      : resolvedAudience === 'staff'
        ? 'Portal Alerts'
        : 'Promotions';
  const channelDescription =
    resolvedAudience === 'distributor'
      ? 'Winning Heaven Distributor request alerts'
      : resolvedAudience === 'staff'
        ? 'Winning Heaven Portal request alerts'
        : 'Winning Heaven offers and promotions';

  if (Capacitor?.getPlatform?.() === 'android') {
    await PushNotifications.createChannel({
      id: channelId,
      name: channelName,
      description: channelDescription,
      importance: 4,
      visibility: 1,
      vibration: true
    });
  }

  let resolveToken;
  let rejectToken;
  const tokenPromise = new Promise((resolve, reject) => {
    resolveToken = resolve;
    rejectToken = reject;
  });
  const registrationHandle = await PushNotifications.addListener('registration', (result) => {
    resolveToken(result.value);
  });
  const errorHandle = await PushNotifications.addListener('registrationError', () => {
    rejectToken(new Error('This native build is not connected to Firebase/APNs yet.'));
  });
  const timeout = window.setTimeout(
    () => rejectToken(new Error('Push registration timed out.')),
    15000
  );

  let token;
  try {
    await PushNotifications.register();
    token = await tokenPromise;
  } finally {
    window.clearTimeout(timeout);
    await registrationHandle.remove();
    await errorHandle.remove();
  }

  const response = await fetch('/api/push-subscriptions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: String(userEmail || '').trim().toLowerCase(),
      nativeToken: token,
      platform: Capacitor?.getPlatform?.() || 'android',
      audience: resolvedAudience,
      distributorId:
        resolvedAudience === 'distributor'
          ? String(distributorId || '').trim()
          : resolvedAudience === 'player'
            ? String(distributorId || '').trim()
            : '',
      userAgent: navigator.userAgent,
      clientKind: 'native',
      standalone: true
    })
  });
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Could not register this device.');
  }

  if (!nativeActionListenerReady) {
    nativeActionListenerReady = true;
    PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
      const isDist = isDistributorNative();
      const isPort = isPortalNative();
      const fallback =
        resolvedAudience === 'distributor' || isDist
          ? '/distributor'
          : resolvedAudience === 'staff' || isPort
            ? getAdminPortalBasePath()
            : '/lobby';
      let targetUrl =
        notification?.data?.url ||
        notification?.data?.adminUrl ||
        notification?.data?.distributorUrl ||
        fallback;

      if (/\/ledger|\/payout|\/deposit|\/withdraw/i.test(targetUrl)) {
        targetUrl =
          resolvedAudience === 'distributor' || isDist
            ? '/distributor/ledger'
            : `${getAdminPortalBasePath()}/ledger`;
      }

      window.location.assign(toPublicAdminPortalPath(targetUrl));
    }).catch(() => {});
  }

  return { nativeToken: token };
}

async function subscribeToWebPush(userEmail, { audience = 'player', distributorId = '' } = {}) {
  if (isIosDevice() && !isStandaloneDisplay()) {
    throw new Error(
      'On iPhone, tap Share → Add to Home Screen, open Winning Heaven from that icon, then enable notifications.'
    );
  }
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window)
  ) {
    throw new Error('Push notifications are not supported on this device.');
  }

  // Ensure SW is controlling this page before PushManager.subscribe (required on iOS PWA).
  let registration;
  try {
    registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    registration = await navigator.serviceWorker.ready;
  } catch (err) {
    throw new Error('Could not start notification service. Close the app and open it again from the Home Screen icon.');
  }

  const keyResponse = await fetch('/api/push-subscriptions', { cache: 'no-store' });
  const keyData = await keyResponse.json();
  if (!keyResponse.ok || !keyData.publicKey) {
    throw new Error(keyData.message || 'Push notifications are not configured yet.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Notification permission was not allowed. Check Settings → Notifications for Winning Heaven.');
  }

  const appServerKey = urlBase64ToUint8Array(keyData.publicKey);
  let subscription = await registration.pushManager.getSubscription();

  // iOS is fragile if we unsubscribe every time — reuse a valid subscription.
  // Chrome/Android: refresh subscription when missing only; recreate on subscribe failure.
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: appServerKey
    });
  }

  const resolvedAudience =
    audience === 'distributor' ? 'distributor' : audience === 'staff' ? 'staff' : 'player';

  const postBody = {
    email: String(userEmail || '').trim().toLowerCase(),
    subscription: subscription.toJSON(),
    audience: resolvedAudience,
    distributorId:
      resolvedAudience === 'distributor' || resolvedAudience === 'player'
        ? String(distributorId || '').trim()
        : '',
    userAgent: navigator.userAgent,
    clientKind: detectClientKind(),
    standalone: isStandaloneDisplay()
  };

  let response = await fetch('/api/push-subscriptions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(postBody)
  });
  let data = await response.json();

  // Stale VAPID / dead endpoint — recreate once (skip aggressive unsubscribe-first on iOS).
  if (!response.ok || !data.success) {
    try {
      await subscription.unsubscribe();
    } catch {
      /* ignore */
    }
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: appServerKey
    });
    postBody.subscription = subscription.toJSON();
    response = await fetch('/api/push-subscriptions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(postBody)
    });
    data = await response.json();
  }

  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Could not enable notifications.');
  }

  // Confirm lock-screen path works (local smoke test — does not use remote push).
  try {
    if (registration.showNotification) {
      await registration.showNotification('Winning Heaven', {
        body: 'Lock screen notifications are on. You will get offers here.',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: 'wh-push-enabled',
        data: { url: '/lobby' }
      });
    }
  } catch {
    /* some iOS builds only allow remote push display */
  }

  return subscription;
}

export function readPlayerDistributorIdForPush() {
  try {
    const raw = localStorage.getItem('winning_heaven_session');
    if (raw) {
      const id = String(JSON.parse(raw)?.distributorId || '').trim();
      if (id) return id;
    }
  } catch {
    /* ignore */
  }
  try {
    return String(localStorage.getItem('winning_heaven_distributor_id') || '').trim();
  } catch {
    return '';
  }
}

export async function subscribeToPromoPush(userEmail, distributorId = '') {
  const officeId = String(distributorId || readPlayerDistributorIdForPush() || '').trim();
  let nativeResult = null;
  if (isNativePlatform()) {
    try {
      const audience = isDistributorNative()
        ? 'distributor'
        : isPortalNative()
          ? 'staff'
          : 'player';
      nativeResult = await subscribeToNativePush(userEmail, { audience, distributorId: officeId });
    } catch (error) {
      console.warn('Native push registration error:', error?.message || error);
    }
  }

  // Dual-subscribe: also ensure Web Push (VAPID) is subscribed if supported
  try {
    if (supportsWebPush()) {
      await subscribeToWebPush(userEmail, { audience: 'player', distributorId: officeId });
    }
  } catch (webErr) {
    if (!nativeResult) {
      console.warn('Web push registration error:', webErr?.message || webErr);
    }
  }

  return nativeResult;
}

/** Winning Heaven Portal (admin/staff) — lock-screen alerts for new requests. */
export async function subscribeToStaffPush(userEmail) {
  if (isNativePlatform()) {
    try {
      return await subscribeToNativePush(userEmail, { audience: 'staff' });
    } catch (error) {
      const message = String(error?.message || '');
      if (/permission was not allowed/i.test(message)) throw error;
    }
  }
  return subscribeToWebPush(userEmail, { audience: 'staff' });
}

/** Winning Heaven Distributor APK — lock-screen alerts for that distributor's requests. */
export async function subscribeToDistributorPush(userEmail, distributorId) {
  if (isNativePlatform()) {
    try {
      return await subscribeToNativePush(userEmail, {
        audience: 'distributor',
        distributorId
      });
    } catch (error) {
      const message = String(error?.message || '');
      if (/permission was not allowed/i.test(message)) throw error;
    }
  }
  return subscribeToWebPush(userEmail, {
    audience: 'distributor',
    distributorId
  });
}

export async function unsubscribeFromPromoPush(userEmail) {
  if (isNativePlatform()) return;
  const subscription = await getExistingPushSubscription();
  if (!subscription) return;

  await fetch('/api/push-subscriptions', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: String(userEmail || '').trim().toLowerCase(),
      endpoint: subscription.endpoint
    })
  });
  await subscription.unsubscribe();
}

/** Listen for Service Worker broadcast messages to play notification sound when push arrives */
export function initPushAudioListener(customSoundUrl) {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  if (window.__swPushAudioBound) return;
  window.__swPushAudioBound = true;

  navigator.serviceWorker.addEventListener('message', async (event) => {
    if (event.data?.type === 'PUSH_RECEIVED') {
      try {
        const { playNotificationSound } = await import('./notificationSound');
        playNotificationSound(event.data?.soundUrl || customSoundUrl || '/api/settings/audio');
      } catch (_) {
        // ignore
      }
    }
  });
}

/**
 * Auto-prompts native Chrome / Safari notification permission on first user tap/click anywhere.
 * If user grants, silently saves push subscription with userEmail.
 * If already granted, auto-subscribes silently in the background.
 */
export function initFirstGesturePushPrompt(userEmail, onSubscribed) {
  if (typeof window === 'undefined' || !userEmail) return () => {};
  if (!supportsWebPush()) return () => {};

  // If already granted, auto-subscribe silently in background
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    subscribeToPromoPush(userEmail)
      .then((sub) => {
        try { localStorage.setItem('wh_push_subscribed', 'true'); } catch {}
        if (onSubscribed) onSubscribed(sub, true);
      })
      .catch(() => {});
    return () => {};
  }

  // If already denied, browser won't show prompt anyway
  if (typeof Notification !== 'undefined' && Notification.permission === 'denied') {
    return () => {};
  }

  // Don't re-prompt if user dismissed within the last 2 days
  try {
    const dismissedTs = localStorage.getItem('wh_push_dismissed_ts');
    if (dismissedTs && Date.now() - Number(dismissedTs) < 2 * 24 * 60 * 60 * 1000) {
      return () => {};
    }
  } catch {}

  let triggered = false;
  const triggerPrompt = async () => {
    if (triggered) return;
    triggered = true;
    cleanListeners();

    try {
      if (typeof Notification === 'undefined' || Notification.permission !== 'default') return;
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        const sub = await subscribeToPromoPush(userEmail);
        try { localStorage.setItem('wh_push_subscribed', 'true'); } catch {}
        if (onSubscribed) onSubscribed(sub, false);
      } else if (perm === 'denied') {
        try { localStorage.setItem('wh_push_dismissed_ts', String(Date.now())); } catch {}
      }
    } catch (err) {
      console.warn('First gesture push prompt error:', err);
    }
  };

  const cleanListeners = () => {
    window.removeEventListener('pointerdown', triggerPrompt, true);
    window.removeEventListener('click', triggerPrompt, true);
    window.removeEventListener('touchend', triggerPrompt, true);
  };

  window.addEventListener('pointerdown', triggerPrompt, { capture: true, once: true });
  window.addEventListener('click', triggerPrompt, { capture: true, once: true });
  window.addEventListener('touchend', triggerPrompt, { capture: true, once: true });

  return cleanListeners;
}

