/**
 * Per-slide lobby hero art (shown in right panel with object-fit: contain — no crop).
 * Recommended upload size for custom slide art: 640×480 or 800×600 (4:3).
 */

const ACTION_BACKDROPS = {
  freeplay: { url: '/christmas_offer_gift.jpg', position: 'center center' },
  christmas: { useSettings: 'christmasHeroImage', fallback: '/christmas_casino_hero.jpg', position: '82% 42%' },
  referrals: { url: '/christmas_offer_jackpot.jpg', position: 'center 40%' },
  deposit: { url: '/christmas_casino_hero.jpg', position: '80% 45%' }
};

function wrongArtForAction(action, url) {
  if (!action || !url) return false;
  const isCasino = url.includes('christmas_casino_hero');
  if (isCasino && (action === 'referrals' || action === 'freeplay')) return true;
  return false;
}

export function resolveHeroSlideBackdrop(slide, frontendSettings = {}) {
  if (!slide) return null;

  let custom = typeof slide.imageUrl === 'string' ? slide.imageUrl.trim() : '';
  if (custom && wrongArtForAction(slide.action, custom)) custom = '';
  if (custom) {
    const position =
      slide.bgPosition?.trim() ||
      (slide.action === 'christmas' || slide.action === 'deposit' ? '80% 42%' : 'center center');
    return { url: custom, position };
  }

  const spec = ACTION_BACKDROPS[slide.action];
  if (!spec) return null;

  let url = spec.url;
  if (spec.useSettings) {
    url = (frontendSettings[spec.useSettings] || spec.fallback || '').trim();
  }
  if (!url) return null;

  return { url, position: spec.position };
}

export function enrichAnnouncementsWithBackdrops(rawList, frontendSettings = {}) {
  const list = Array.isArray(rawList) && rawList.length > 0 ? rawList : [];
  return list.map((slide) => ({
    ...slide,
    _backdrop: resolveHeroSlideBackdrop(slide, frontendSettings)
  }));
}