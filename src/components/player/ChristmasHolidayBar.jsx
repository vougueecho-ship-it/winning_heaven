'use client';

const DEFAULT_OFFERS = [
  { id: 1, image: '/christmas_offer_santa.jpg' },
  { id: 2, image: '/christmas_offer_gift.jpg' },
  { id: 3, image: '/christmas_offer_jackpot.jpg' }
];

export default function ChristmasHolidayBar({ frontendSettings = {}, onOpen }) {
  const fromSettings = frontendSettings?.christmasOffers;
  const offers =
    Array.isArray(fromSettings) && fromSettings.length > 0
      ? fromSettings.map((o, i) => ({
          id: o.id ?? i + 1,
          image: o.image || DEFAULT_OFFERS[i]?.image || ''
        }))
      : DEFAULT_OFFERS;

  return (
    <button type="button" className="lobby-christmas-bar" onClick={onOpen}>
      <span className="lobby-christmas-bar-pattern" aria-hidden />
      <span className="lobby-christmas-bar-thumbs" aria-hidden>
        {offers.slice(0, 3).map((o) =>
          o.image ? (
            <img key={o.id} src={o.image} alt="" className="lobby-christmas-bar-thumb" loading="lazy" />
          ) : (
            <span key={o.id} className="lobby-christmas-bar-thumb lobby-christmas-bar-thumb--emoji">
              🎁
            </span>
          )
        )}
      </span>
      <span className="lobby-christmas-bar-copy">
        <span className="lobby-christmas-bar-tag">🎄 HOLIDAY LIVE</span>
        <span className="lobby-christmas-bar-title">Pick your Santa match — up to 150% deposit bonus</span>
      </span>
      <span className="lobby-christmas-bar-cta">VIEW OFFERS</span>
    </button>
  );
}