'use client';

import { useEffect, useMemo, useState } from 'react';

const DEFAULT_OFFERS = [
  { id: 1, name: 'Santa Surprise', percent: 120, icon: '🎅', image: '/christmas_offer_santa.jpg' },
  { id: 2, name: 'North Pole Reload', percent: 100, icon: '🎁', image: '/christmas_offer_gift.jpg' },
  { id: 3, name: 'Snowfall Jackpot', percent: 150, icon: '⭐', image: '/christmas_offer_jackpot.jpg' }
];

export default function ChristmasOffersPanel({
  frontendSettings = {},
  currentUser,
  onOpenDeposit,
  onOpenAuth,
  showToast,
  compact = false
}) {
  if (frontendSettings?.christmasActive === false) return null;

  const offers = useMemo(() => {
    const fromSettings = frontendSettings?.christmasOffers;
    if (Array.isArray(fromSettings) && fromSettings.length > 0) {
      return fromSettings.map((o, i) => ({
        id: o.id ?? i + 1,
        name: o.name || `Offer ${i + 1}`,
        percent: Number(o.percent) || 100,
        icon: o.icon || '🎁',
        image: o.image || DEFAULT_OFFERS[i]?.image || ''
      }));
    }
    return DEFAULT_OFFERS;
  }, [frontendSettings?.christmasOffers]);

  const [selectedId, setSelectedId] = useState(null);
  const [claimed, setClaimed] = useState(null);
  const [claiming, setClaiming] = useState(false);

  useEffect(() => {
    if (!currentUser?.email) return;
    fetch(`/api/season/christmas?email=${encodeURIComponent(currentUser.email)}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.success && data.claimedOffer) {
          setClaimed(data.claimedOffer);
          setSelectedId(data.claimedOffer.id);
          try {
            localStorage.setItem('active_christmas_offer', JSON.stringify(data.claimedOffer));
          } catch {
            /* ignore */
          }
        }
      })
      .catch(() => {});
  }, [currentUser?.email]);

  const handleClaim = async () => {
    if (!currentUser?.email) {
      onOpenAuth?.('login');
      return;
    }
    const picked = offers.find((o) => o.id === selectedId);
    if (!picked) {
      showToast?.('Select an offer first.', 'error');
      return;
    }
    setClaiming(true);
    try {
      const res = await fetch('/api/season/christmas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: currentUser.email,
          offerId: picked.id,
          name: picked.name,
          bonusPercent: picked.percent
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Could not claim offer.');
      setClaimed(data.claimedOffer);
      try {
        localStorage.setItem('active_christmas_offer', JSON.stringify(data.claimedOffer));
      } catch {
        /* ignore */
      }
      showToast?.(`🎄 ${picked.name} active! +${picked.percent}% on your next deposit.`, 'success');
    } catch (err) {
      showToast?.(err.message || 'Claim failed.', 'error');
    } finally {
      setClaiming(false);
    }
  };

  const activeOffer = claimed || offers.find((o) => o.id === selectedId);

  return (
    <div className={compact ? 'christmas-offers-compact' : 'christmas-offers-panel'}>
      <p className="christmas-offers-hint">
        Pick one holiday match, claim it, then deposit — games stay at the top of your lobby.
      </p>
      <div className="christmas-offers-scroll">
        {offers.map((offer) => {
          const isSelected = selectedId === offer.id;
          const isClaimed = claimed?.id === offer.id;
          return (
            <button
              key={offer.id}
              type="button"
              className={`christmas-offer-pill ${isSelected ? 'is-selected' : ''}`}
              onClick={() => setSelectedId(offer.id)}
            >
              {offer.image ? (
                <img src={offer.image} alt="" className="christmas-offer-pill-img" loading="lazy" />
              ) : (
                <span className="christmas-offer-pill-emoji">{offer.icon}</span>
              )}
              <span className="christmas-offer-pill-name">{offer.name}</span>
              <span className="christmas-offer-pill-pct">+{offer.percent}%</span>
              {isClaimed && <span className="christmas-offer-pill-active">ACTIVE</span>}
            </button>
          );
        })}
      </div>
      <div className="christmas-offers-actions">
        <span className="christmas-offers-selected">
          {activeOffer ? (
            <>
              <strong>{activeOffer.name}</strong> (+{activeOffer.percent}%)
            </>
          ) : (
            'Select an offer'
          )}
        </span>
        <div className="christmas-offers-btns">
          {!claimed && (
            <button type="button" className="christmas-claim-btn" onClick={handleClaim} disabled={claiming || !selectedId}>
              {claiming ? 'Claiming…' : 'Claim'}
            </button>
          )}
          <button
            type="button"
            className="christmas-claim-btn christmas-claim-btn-gold"
            onClick={() => (currentUser?.email ? onOpenDeposit?.() : onOpenAuth?.('login'))}
          >
            Deposit
          </button>
        </div>
      </div>
    </div>
  );
}