'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { enrichAnnouncementsWithBackdrops } from '../../lib/heroSlideBackdrop';

const FALLBACK_ANNOUNCEMENTS = [
  {
    title: '🎁 $3 FREEPLAY BONUS TASK',
    subtitle: 'Move our verification email from Spam to Inbox, upload proof, and get $3 instant credits!',
    cta: 'CLAIM $3 FREEPLAY',
    action: 'freeplay',
    badge: 'TASK REWARD',
    bg: 'linear-gradient(135deg, rgba(28,18,50,0.95) 0%, rgba(10,14,32,0.95) 100%)'
  },
  {
    title: '🎄 CHRISTMAS CASHOUT FEST',
    subtitle: 'Santa deposit matches — open holiday offers and claim your festive bonus.',
    cta: 'VIEW OFFERS',
    action: 'christmas',
    badge: 'HOLIDAY LIVE',
    bg: 'linear-gradient(135deg, rgba(20,16,40,0.95) 0%, rgba(10,12,24,0.95) 100%)'
  },
  {
    title: 'VIP REFERRAL REWARDS',
    subtitle: 'Invite your gaming crew and earn instant cash bonuses on all friend deposits!',
    cta: 'START EARNING',
    action: 'referrals',
    badge: 'UNLIMITED CASH',
    bg: 'linear-gradient(135deg, rgba(14,24,36,0.95) 0%, rgba(6,12,20,0.95) 100%)'
  }
];

export default function PlayerHeroBanner({
  frontendSettings = {},
  onOpenDeposit,
  onOpenReferrals,
  onOpenFreeplay,
  onOpenChristmas,
  christmasActive = false
}) {
  const announcements = useMemo(
    () =>
      enrichAnnouncementsWithBackdrops(
        frontendSettings.announcements?.length ? frontendSettings.announcements : FALLBACK_ANNOUNCEMENTS,
        frontendSettings
      ),
    [frontendSettings]
  );

  const [currentIndex, setCurrentIndex] = useState(0);

  useEffect(() => {
    if (announcements.length <= 1) return;
    const timer = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % announcements.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [announcements.length]);

  const current = announcements[currentIndex] || announcements[0];
  const backdrop = current?._backdrop;
  const actionClass = current?.action ? ` action-${current.action}` : '';

  return (
    <div className={`hero-banner-outer${christmasActive ? ' christmas-hero-frame is-season' : ''}`}>
      <AnimatePresence mode="wait">
        <motion.div
          key={currentIndex}
          initial={{ opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -12 }}
          transition={{ duration: 0.35 }}
          className={`hero-banner-content${backdrop ? ' has-bg-image' : ' has-solid-bg'}`}
          data-slide-action={current?.action || ''}
        >
          {backdrop ? (
            <>
              <div
                className="hero-banner-solid hero-banner-solid--split"
                style={{
                  background:
                    current.bg ||
                    'linear-gradient(90deg, rgba(10, 14, 28, 0.98) 0%, rgba(12, 10, 24, 0.88) 100%)'
                }}
                aria-hidden
              />
              <div className={`hero-banner-art-panel${actionClass}`}>
                <img
                  className="hero-banner-slide-art"
                  src={backdrop.url}
                  alt=""
                  loading={currentIndex === 0 ? 'eager' : 'lazy'}
                  decoding="async"
                />
              </div>
            </>
          ) : (
            <div className="hero-banner-solid" style={{ background: current.bg }} />
          )}
          <div className={`hero-banner-shade${backdrop ? ` is-photo${actionClass}` : ''}`} />

          <div className="hero-banner-inner">
            <div className="hero-banner-badge">
              <span className="badge-gold" style={{ fontSize: '0.68rem', padding: '0.2rem 0.55rem' }}>
                <i className="fa-solid fa-bolt" style={{ marginRight: '0.3rem' }} />
                {current.badge || 'SPECIAL OFFER'}
              </span>
            </div>
            <h1 className="hero-banner-title">{current.title}</h1>
            <p className="hero-banner-desc">{current.subtitle}</p>
            <div className="hero-banner-actions">
              {current.action === 'referrals' ? (
                <button type="button" onClick={onOpenReferrals} className="btn-cyan-glow hero-banner-btn">
                  <i className="fa-solid fa-users-viewfinder" /> {current.cta || 'REFER FRIENDS'}
                </button>
              ) : current.action === 'freeplay' ? (
                <button
                  type="button"
                  onClick={onOpenFreeplay}
                  className="btn-gold-glow hero-banner-btn"
                  style={{ background: 'linear-gradient(135deg, #00e676 0%, #00a152 100%)', color: '#000' }}
                >
                  <i className="fa-solid fa-gift" /> {current.cta || 'CLAIM $3 FREEPLAY'}
                </button>
              ) : current.action === 'christmas' ? (
                <button
                  type="button"
                  onClick={() => (onOpenChristmas ? onOpenChristmas() : onOpenDeposit?.())}
                  className="btn-gold-glow hero-banner-btn"
                >
                  <i className="fa-solid fa-gift" /> {current.cta || 'VIEW OFFERS'}
                </button>
              ) : (
                <button type="button" onClick={onOpenDeposit} className="btn-gold-glow hero-banner-btn">
                  <i className="fa-solid fa-coins" /> {current.cta || 'CLAIM BONUS NOW'}
                </button>
              )}
            </div>
          </div>
        </motion.div>
      </AnimatePresence>

      {announcements.length > 1 && (
        <div className="hero-banner-dots">
          {announcements.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setCurrentIndex(idx)}
              className={idx === currentIndex ? 'is-active' : ''}
              aria-label={`Slide ${idx + 1}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}