'use client';

/**
 * Full-viewport festive background (lobby + auth). Sits behind all content.
 */
export default function ChristmasSiteBackdrop({
  imageUrl = '/christmas_casino_hero.jpg',
  active = true,
  scope = 'viewport'
}) {
  if (!active) return null;

  const url = imageUrl?.trim() || '/christmas_casino_hero.jpg';
  const scopeClass = scope === 'lobby' ? ' is-lobby-pane' : '';

  return (
    <div className={`christmas-site-backdrop${scopeClass}`} aria-hidden>
      <img className="christmas-site-backdrop-img" src={url} alt="" />
      <div className="christmas-site-backdrop-tint" />
      <div className="christmas-site-backdrop-glow" />
    </div>
  );
}