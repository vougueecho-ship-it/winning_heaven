'use client';

import React, { useState, useEffect, useRef } from 'react';
import PanelModalBackdrop from './PanelModalBackdrop';
import PlayerSupportModal from './player/PlayerSupportModal';
import { buildGatewayRedirectTemplate } from '../lib/gatewayPayLink';
import { downloadProofImage, proofDownloadFilename } from '../lib/downloadProofImage';
import { resolveProtectedMediaUrl } from '../lib/staffSessionClient';
import { secureFetch } from '../lib/secureFetcher';

/** Full-screen image viewer for chat attachments / proofs (works with base64; no new tab). */
export function ImageLightbox({ src, onClose, alt = 'Screenshot' }) {
  if (!src) return null;
  const displaySrc = resolveProtectedMediaUrl(src);

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.94)',
        zIndex: 100000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        cursor: 'zoom-out'
      }}
    >
      <div style={{ position: 'absolute', top: '1rem', right: '1rem', display: 'flex', alignItems: 'center', gap: '0.6rem', zIndex: 2 }}>
        <button
          type="button"
          onClick={async (e) => {
            e.stopPropagation();
            try {
              const res = await secureFetch(displaySrc);
              const blob = await res.blob();
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `image-${Date.now()}.jpg`;
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              URL.revokeObjectURL(url);
            } catch {
              window.open(displaySrc, '_blank');
            }
          }}
          aria-label="Download"
          title="Download Image"
          style={{
            background: 'rgba(255,255,255,0.15)',
            border: '1px solid rgba(255,255,255,0.3)',
            borderRadius: '50%',
            color: '#fff',
            width: '42px',
            height: '42px',
            fontSize: '1rem',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <i className="fa-solid fa-download" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          title="Close"
          style={{
            background: 'rgba(255,255,255,0.15)',
            border: '1px solid rgba(255,255,255,0.3)',
            borderRadius: '50%',
            color: '#fff',
            width: '42px',
            height: '42px',
            fontSize: '1.5rem',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          &times;
        </button>
      </div>
      <img
        src={displaySrc}
        alt={alt}
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: '96%',
          maxHeight: '92vh',
          width: 'auto',
          height: 'auto',
          objectFit: 'contain',
          borderRadius: '10px',
          border: '2px solid var(--gold-primary)',
          boxShadow: '0 0 40px rgba(255,215,0,0.18)',
          cursor: 'default'
        }}
      />
    </div>
  );
}

// --- A) CUSTOMER SUPPORT MODAL ---
export function SupportModal({ isOpen, onClose, currentUser, onMessagesSeen }) {
  return (
    <PlayerSupportModal
      isOpen={isOpen}
      onClose={onClose}
      currentUser={currentUser}
      onMessagesSeen={onMessagesSeen}
    />
  );
}
// --- B) GOOGLE WARNING MODAL ---
export function GoogleWarningModal({ isOpen, onClose }) {
  if (!isOpen) return null;

  return (
    <PanelModalBackdrop onClick={onClose}>
      <div className="modal-content border-red" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>
            <i className="fa-solid fa-triangle-exclamation text-red"></i> Browser Limitation
          </h3>
          <button type="button" className="close-modal" onClick={onClose}>
            &times;
          </button>
        </div>
        <div className="modal-body">
          <p>Google authentication is blocked inside Facebook/Messenger's webview wrapper for safety.</p>
          <p className="text-secondary">
            Please click the top-right menu icon in Messenger (the <strong>three dots</strong> or{' '}
            <strong>compass icon</strong>) and select <strong>"Open in Chrome"</strong> or{' '}
            <strong>"Open in Safari"</strong> to continue with Google.
          </p>
          <button type="button" className="submit-btn red-btn" onClick={onClose}>
            <span>UNDERSTOOD</span>
          </button>
        </div>
      </div>
    </PanelModalBackdrop>
  );
}

// --- C) ADMIN GAME ADD/EDIT MODAL (LOGO UPLOADER INTEGRATED) ---
export function AdminGameModal({ isOpen, onClose, onSave, editGame }) {
  const [title, setTitle] = useState('');
  const [badge, setBadge] = useState('none');
  const [image, setImage] = useState('');
  const [link, setLink] = useState('https://play.winningheaven.com/game');

  const [titleError, setTitleError] = useState('');
  const [linkError, setLinkError] = useState('');
  const [imageError, setImageError] = useState('');

  useEffect(() => {
    if (isOpen) {
      if (editGame) {
        setTitle(editGame.title);
        setBadge(editGame.badge);
        setImage(editGame.image);
        setLink(editGame.link);
      } else {
        setTitle('');
        setBadge('none');
        setImage('');
        setLink('https://play.winningheaven.com/game');
      }
      setTitleError('');
      setLinkError('');
      setImageError('');
    }
  }, [isOpen, editGame]);

  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleLogoUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (file.size > 8 * 1024 * 1024) {
      setImageError('Logo cover image size must be less than 8MB.');
      e.target.value = '';
      return;
    }

    try {
      const compressed = await compressImageFile(file, { maxSize: 512, quality: 0.72 });
      setImage(compressed);
      setImageError('');
    } catch {
      const reader = new FileReader();
      reader.onloadend = () => {
        setImage(reader.result);
        setImageError('');
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    let isValid = true;

    if (title.trim() === '') {
      setTitleError('Game title is required');
      isValid = false;
    }

    if (link.trim() === '') {
      setLinkError('Target play link is required');
      isValid = false;
    }

    if (image.trim() === '') {
      setImageError('Please upload a game cover logo graphic.');
      isValid = false;
    }

    if (isValid) {
      setIsSubmitting(true);
      try {
        await onSave({
          id: editGame ? editGame.id : null,
          title: title.trim(),
          badge,
          image,
          link: link.trim(),
        });
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <PanelModalBackdrop onClick={onClose}>
      <div className="modal-content border-gold" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>
            <i className="fa-solid fa-plus-circle gold-text"></i>{' '}
            {editGame ? 'Edit Game' : 'Add New Game'}
          </h3>
          <button type="button" className="close-modal" onClick={onClose}>
            &times;
          </button>
        </div>
        <div className="modal-body">
          <form onSubmit={handleSubmit} noValidate>
            <div className="input-group">
              <label htmlFor="game-title-input">Game Title</label>
              <div className="input-wrapper">
                <i className="fa-solid fa-gamepad input-icon"></i>
                <input
                  type="text"
                  id="game-title-input"
                  placeholder="e.g. Juwa 2.0"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setTitleError('');
                  }}
                  required
                />
              </div>
              <span className="error-msg">{titleError}</span>
            </div>

            <div className="input-group">
              <label htmlFor="game-badge-select">Badge Type</label>
              <div className="input-wrapper select-wrapper">
                <i className="fa-solid fa-tag input-icon"></i>
                <select
                  id="game-badge-select"
                  value={badge}
                  onChange={(e) => setBadge(e.target.value)}
                  required
                >
                  <option value="none">None</option>
                  <option value="hot">HOT (Red Badge)</option>
                  <option value="new">NEW (Gold Badge)</option>
                </select>
              </div>
            </div>

            {/* Logo Image Uploader */}
            <div className="input-group">
              <label htmlFor="game-logo-uploader">Upload Game Logo / Graphic</label>
              <div className="input-wrapper">
                <i className="fa-solid fa-image input-icon"></i>
                <input
                  type="file"
                  id="game-logo-uploader"
                  accept="image/*"
                  onChange={handleLogoUpload}
                  style={{ border: 'none', background: 'none', color: '#fff', fontSize: '0.75rem', cursor: 'pointer', padding: '0.4rem 0', width: '100%' }}
                  required={!editGame}
                />
              </div>
              <span className="error-msg">{imageError}</span>
              {image && (
                <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <div style={{ width: '40px', height: '40px', overflow: 'hidden', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)' }}>
                    <img src={image} alt="Cover Preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  </div>
                  <span style={{ fontSize: '0.7rem', color: '#4ade80', fontWeight: 'bold' }}>Logo selected.</span>
                </div>
              )}
            </div>

            <div className="input-group">
              <label htmlFor="game-link-input">Target Play Link (External URL)</label>
              <div className="input-wrapper">
                <i className="fa-solid fa-link input-icon"></i>
                <input
                  type="url"
                  id="game-link-input"
                  placeholder="e.g. https://play.juwa.org/"
                  value={link}
                  onChange={(e) => {
                    setLink(e.target.value);
                    setLinkError('');
                  }}
                  required
                />
              </div>
              <span className="error-msg">{linkError}</span>
            </div>

            <button type="submit" className="submit-btn" disabled={isSubmitting}>
              <span>{isSubmitting ? 'SAVING...' : (editGame ? 'UPDATE GAME' : 'SAVE GAME')}</span>
              <div className="btn-glow"></div>
            </button>
          </form>
        </div>
      </div>
    </PanelModalBackdrop>
  );
}

// --- D) DYNAMIC CHOOSE PAYMENT METHOD MODAL (MAPPED FROM DATABASES) ---
export function PaymentMethodModal({ isOpen, onClose, amount, gateways = [], onSelectMethod }) {
  if (!isOpen) return null;

  return (
    <PanelModalBackdrop onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '420px' }}>
        <div className="modal-header" style={{ borderBottom: 'none', paddingBottom: '0.25rem' }}>
          <h3 style={{ textTransform: 'uppercase', fontSize: '0.85rem', letterSpacing: '0.05em' }}>
            Choose Payment Method
          </h3>
          <button type="button" className="close-modal" onClick={onClose}>
            &times;
          </button>
        </div>

        <div className="modal-body" style={{ padding: '0 1.5rem 1.5rem 1.5rem', textAlign: 'center' }}>
          <span style={{ fontSize: '0.65rem', textTransform: 'uppercase', color: 'var(--text-muted)', letterSpacing: '0.1em' }}>
            Deposit Amount
          </span>
          <h2 style={{ fontSize: '3rem', fontFamily: 'var(--font-heading)', color: '#00d2ff', textShadow: '0 0 15px rgba(0, 210, 255, 0.4)', margin: '0.25rem 0 1.5rem 0', fontWeight: '900' }}>
            ${parseFloat(amount || 0).toFixed(2)}
          </h2>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxHeight: '350px', overflowY: 'auto', paddingRight: '4px' }}>
            {gateways.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>No payment methods available.</p>
            ) : (
              gateways.map((g) => {
                let btnStyle = { background: '#94a3b8' };
                if (g.theme === 'chime') {
                  btnStyle = { background: '#2ecc71' };
                } else if (g.theme === 'cashapp') {
                  btnStyle = { background: '#00d632', color: '#000' };
                } else if (g.theme === 'stripe') {
                  btnStyle = { background: '#635bff' };
                } else if (g.theme === 'crypto') {
                  btnStyle = { background: 'linear-gradient(135deg, #a855f7 0%, #ec4899 100%)' };
                } else if (g.theme === 'zelle') {
                  btnStyle = { background: '#7413dc' };
                } else if (g.theme === 'paypal') {
                  btnStyle = { background: '#0079c1' };
                } else if (g.theme === 'venmo') {
                  btnStyle = { background: '#008cff' };
                } else if (g.theme === 'applepay') {
                  btnStyle = { background: '#000000', color: '#fff', border: '1px solid #555' };
                } else if (g.theme === 'googlepay') {
                  btnStyle = { background: '#fff', color: '#1f1f1f' };
                }

                return (
                  <div key={g.id} className="payment-gateway-option" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-muted)', borderRadius: '14px', padding: '1rem', textAlign: 'left' }}>
                    <h4 style={{ fontSize: '0.9rem', color: '#fff', fontWeight: '700', marginBottom: '0.15rem' }}>{g.name}</h4>
                    <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>{g.subtitle}</p>
                    <button
                      type="button"
                      className="submit-btn"
                      onClick={() => onSelectMethod(g)}
                      style={{ ...btnStyle, boxShadow: 'none', padding: '0.75rem', marginTop: 0 }}
                    >
                      <span style={{ fontSize: '0.8rem', fontWeight: '900' }}>CONTINUE WITH {g.name.toUpperCase()}</span>
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </PanelModalBackdrop>
  );
}

// --- E) ADMIN APPROVE ACCOUNT REQUEST MODAL ---
export function ApproveAccountModal({ isOpen, onClose, onApprove, requestDetails }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const [userError, setUserError] = useState('');
  const [passError, setPassError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen && requestDetails && requestDetails.userEmail) {
      const randomSuf = Math.floor(100 + Math.random() * 900);
      const emailStr = requestDetails.userEmail || '';
      const cleanEmail = (emailStr.split('@')[0] || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      setUsername(`${cleanEmail}${randomSuf}`);

      const charSet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      let randPass = '';
      for (let i = 0; i < 8; i++) {
        randPass += charSet.charAt(Math.floor(Math.random() * charSet.length));
      }
      setPassword(randPass);

      setUserError('');
      setPassError('');
    }
  }, [isOpen, requestDetails]);

  if (!isOpen || !requestDetails) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    let isValid = true;
    if (username.trim() === '') {
      setUserError('Username is required');
      isValid = false;
    }
    if (password.trim() === '') {
      setPassError('Password is required');
      isValid = false;
    }

    if (isValid) {
      setIsSubmitting(true);
      try {
        await onApprove({
          requestId: requestDetails?.id || '',
          userEmail: requestDetails?.userEmail || '',
          gameTitle: requestDetails?.gameTitle || '',
          username: username.trim(),
          password: password.trim()
        });
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <PanelModalBackdrop onClick={onClose}>
      <div className="modal-content border-gold" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>
            <i className="fa-solid fa-user-check gold-text"></i> Approve Game Account
          </h3>
          <button type="button" className="close-modal" onClick={onClose}>
            &times;
          </button>
        </div>
        <div className="modal-body">
          <p style={{ fontSize: '0.775rem', color: 'var(--text-muted)', marginBottom: '1.25rem' }}>
            Allocating a new gaming account for player <strong>{requestDetails?.userEmail || 'Unknown'}</strong> on game <strong>{requestDetails?.gameTitle || 'Unknown'}</strong>.
          </p>

          <form onSubmit={handleSubmit} noValidate>
            <div className="input-group">
              <label htmlFor="allot-username">Login Username</label>
              <div className="input-wrapper">
                <i className="fa-solid fa-user-gear input-icon"></i>
                <input
                  type="text"
                  id="allot-username"
                  value={username}
                  onChange={(e) => { setUsername(e.target.value); setUserError(''); }}
                  required
                />
              </div>
              <span className="error-msg">{userError}</span>
            </div>

            <div className="input-group">
              <label htmlFor="allot-password">Login Password</label>
              <div className="input-wrapper">
                <i className="fa-solid fa-key input-icon"></i>
                <input
                  type="text"
                  id="allot-password"
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setPassError(''); }}
                  required
                />
              </div>
              <span className="error-msg">{passError}</span>
            </div>

            <button type="submit" className="submit-btn" style={{ marginTop: '0.5rem' }} disabled={isSubmitting}>
              <span>{isSubmitting ? 'TRANSMITTING...' : 'APPROVE & TRANSMIT'}</span>
              <div className="btn-glow"></div>
            </button>
          </form>
        </div>
      </div>
    </PanelModalBackdrop>
  );
}

// --- F) DYNAMIC PAYMENT GATEWAY ADD/EDIT MODAL (QR CODE UPLOADER INTEGRATED) ---
export function AdminGatewayModal({ isOpen, onClose, onSave, editGateway }) {
  const [name, setName] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [tag, setTag] = useState('');
  const [phone, setPhone] = useState('');
  const [theme, setTheme] = useState('chime');
  const [qrImage, setQrImage] = useState('');
  const [redirectUrl, setRedirectUrl] = useState('');
  const [isVisibleOnDeposit, setIsVisibleOnDeposit] = useState(true);
  const [depositMode, setDepositMode] = useState('active');

  // Withdrawal configurations — default ON so new gateways appear for cashout too
  const [isWithdrawActive, setIsWithdrawActive] = useState(true);
  const [requireNameOnTag, setRequireNameOnTag] = useState(true);
  const [requireTag, setRequireTag] = useState(true);
  const [requirePhoneOnTag, setRequirePhoneOnTag] = useState(true);
  const [requireEmailOnTag, setRequireEmailOnTag] = useState(false);

  const [nameError, setNameError] = useState('');
  const [tagError, setTagError] = useState('');
  const [qrError, setQrError] = useState('');
  const [redirectError, setRedirectError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const linkHintByTheme = {
    cashapp: 'Paste your exact pay URL (e.g. cashtap.cash) — saved as you type. Add {amount} only if you want the deposit amount in the link.',
    paypal: 'PayPal: username → paypal.me link, or paste your full PayPal link',
    venmo: 'Venmo: @username → pay link with amount + note code',
    stripe: 'Stripe: paste your Stripe payment / checkout link (required)',
    zelle: 'Zelle: paste QR link or any custom pay URL (optional)',
    chime: 'Chime: paste pay link if you have one, or use tag + QR',
    crypto: 'Crypto: wallet tag + QR, or a payment page URL',
    applepay: 'Apple Pay: use Support Request mode, then send link/QR via live chat',
    googlepay: 'Google Pay: use Support Request mode, then send link/QR via live chat'
  };

  useEffect(() => {
    if (isOpen) {
      if (editGateway) {
        setName(editGateway.name);
        setSubtitle(editGateway.subtitle);
        setTag(editGateway.tag);
        setPhone(editGateway.phone);
        setTheme(editGateway.theme);
        setQrImage(editGateway.qrImage);
        setRedirectUrl(editGateway.redirectUrl || '');
        setIsVisibleOnDeposit(editGateway.isVisibleOnDeposit !== false);
        setDepositMode(editGateway.depositMode === 'support_request' ? 'support_request' : 'active');
        setIsWithdrawActive(editGateway.isWithdrawActive === true);
        setRequireNameOnTag(editGateway.requireNameOnTag !== false);
        setRequireTag(editGateway.requireTag !== false);
        setRequirePhoneOnTag(editGateway.requirePhoneOnTag !== false);
        setRequireEmailOnTag(editGateway.requireEmailOnTag === true);
      } else {
        setName('');
        setSubtitle('');
        setTag('');
        setPhone('');
        setTheme('chime');
        setQrImage('');
        setRedirectUrl('');
        setIsVisibleOnDeposit(true);
        setDepositMode('active');
        setIsWithdrawActive(false);
        setRequireNameOnTag(true);
        setRequireTag(true);
        setRequirePhoneOnTag(true);
        setRequireEmailOnTag(false);
      }
      setNameError('');
      setTagError('');
      setQrError('');
      setRedirectError('');
    }
  }, [isOpen, editGateway]);

  if (!isOpen) return null;

  const handleQrUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (file.size > 8 * 1024 * 1024) {
      setQrError('QR graphic cover image size must be less than 8MB.');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setQrImage(reader.result);
      setQrError('');
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    let isValid = true;

    if (name.trim() === '') {
      setNameError('Gateway Name is required');
      isValid = false;
    }

    const supportOnly = depositMode === 'support_request';
    if (!supportOnly && tag.trim() === '' && redirectUrl.trim() === '' && !['applepay', 'googlepay'].includes(theme)) {
      setTagError('Please enter a Payment Tag (e.g. $Cashtag) or Pay URL.');
      isValid = false;
    }

    if (theme === 'stripe' && !supportOnly && !redirectUrl.trim()) {
      setRedirectError('Paste your Stripe checkout / payment link.');
      isValid = false;
    }

    if (isValid) {
      setIsSubmitting(true);
      try {
        const safeName = name.trim();
        const enteredTag = tag.trim();
        let safeRedirect = redirectUrl.trim();
        if (!safeRedirect && enteredTag) {
          const auto = buildGatewayRedirectTemplate(theme, enteredTag);
          if (auto) safeRedirect = auto;
        }

        await onSave({
          id: editGateway ? editGateway.id : null,
          name: safeName,
          subtitle: subtitle.trim(),
          tag: enteredTag,
          phone: phone.trim(),
          theme,
          qrImage: qrImage.trim(),
          redirectUrl: safeRedirect,
          isWithdrawActive,
          requireNameOnTag: isWithdrawActive ? requireNameOnTag : false,
          requireTag: isWithdrawActive ? requireTag : false,
          requirePhoneOnTag: isWithdrawActive ? requirePhoneOnTag : false,
          requireEmailOnTag: isWithdrawActive ? requireEmailOnTag : false,
          isVisibleOnDeposit,
          depositMode
        });
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <PanelModalBackdrop onClick={onClose}>
      <div className="modal-content border-gold" onClick={(e) => e.stopPropagation()} style={{ overflowY: 'auto', maxHeight: '90vh', maxWidth: '480px', width: '92%' }}>
        <div className="modal-header">
          <h3>
            <i className="fa-solid fa-sliders gold-text"></i>{' '}
            {editGateway ? 'Edit Gateway' : 'Add New Gateway'}
          </h3>
          <button type="button" className="close-modal" onClick={onClose}>
            &times;
          </button>
        </div>
        <div className="modal-body">
          <form onSubmit={handleSubmit} noValidate>
            <div className="input-group">
              <label htmlFor="gt-name">Gateway Name</label>
              <div className="input-wrapper">
                <i className="fa-solid fa-wallet input-icon"></i>
                <input
                  type="text"
                  id="gt-name"
                  placeholder="e.g. Cash App, Stripe, Chime"
                  value={name}
                  onChange={(e) => { setName(e.target.value); setNameError(''); }}
                  required
                />
              </div>
              <span className="error-msg">{nameError}</span>
            </div>

            <div className="input-group">
              <label htmlFor="gt-sub">Description subtitle</label>
              <div className="input-wrapper">
                <i className="fa-solid fa-message input-icon"></i>
                <input
                  type="text"
                  id="gt-sub"
                  placeholder="e.g. Pay using Cash App link"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                />
              </div>
            </div>

            <div className="input-group">
              <label htmlFor="gt-theme">Button Visual Theme</label>
              <div className="input-wrapper select-wrapper">
                <i className="fa-solid fa-palette input-icon"></i>
                <select
                  id="gt-theme"
                  value={theme}
                  onChange={(e) => {
                    setTheme(e.target.value);
                    setTagError('');
                    setQrError('');
                    setRedirectError('');
                  }}
                  required
                >
                  <option value="chime">Chime Green</option>
                  <option value="cashapp">Cash App</option>
                  <option value="stripe">Stripe</option>
                  <option value="crypto">Crypto Pink-Purple Gradient</option>
                  <option value="zelle">Zelle Purple</option>
                  <option value="paypal">PayPal Blue</option>
                  <option value="venmo">Venmo Cyan</option>
                  <option value="applepay">Apple Pay</option>
                  <option value="googlepay">Google Pay</option>
                </select>
              </div>
            </div>

            <div className="input-group" style={{ marginTop: '0.25rem' }}>
              <label htmlFor="gt-deposit-mode">Player deposit behavior</label>
              <div className="input-wrapper select-wrapper">
                <i className="fa-solid fa-user-check input-icon"></i>
                <select
                  id="gt-deposit-mode"
                  value={depositMode}
                  onChange={(e) => setDepositMode(e.target.value)}
                >
                  <option value="active">Active — full pay link, QR, deposit submit</option>
                  <option value="support_request">Support request — tap sends chat message to you</option>
                </select>
              </div>
            </div>

            <label className="checkbox-modern-label" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', margin: '0.75rem 0', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={isVisibleOnDeposit}
                onChange={(e) => setIsVisibleOnDeposit(e.target.checked)}
              />
              <span>Show this method on player Deposit page</span>
            </label>

            <div className="input-group">
              <label htmlFor="gt-tag">Payment Tag / ID Address (e.g. $Cashtag, Chime username)</label>
              <div className="input-wrapper">
                <i className="fa-solid fa-at input-icon"></i>
                <input
                  type="text"
                  id="gt-tag"
                  placeholder="e.g. $MyTag, name@email.com"
                  value={tag}
                  onChange={(e) => { setTag(e.target.value); setTagError(''); }}
                />
              </div>
              <span className="error-msg">{tagError}</span>
            </div>

            <div className="input-group">
              <label htmlFor="gt-redirect">Live Pay Link (players tap to open app / checkout)</label>
              <div className="input-wrapper">
                <i className="fa-solid fa-link input-icon"></i>
                <input
                  type="url"
                  id="gt-redirect"
                  placeholder="https://your-exact-pay-link/"
                  value={redirectUrl}
                  onChange={(e) => { setRedirectUrl(e.target.value); setRedirectError(''); }}
                />
              </div>
              <span className="error-msg">{redirectError}</span>
              <span className="game-tap-tip" style={{ display: 'block', marginTop: '0.35rem', fontSize: '0.65rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                {linkHintByTheme[theme] || 'Paste any payment URL, or leave empty to auto-build from tag (Cash App, PayPal, Venmo).'}
                {' '}
                Optional placeholders: <strong>{'{amount}'}</strong>, <strong>{'{code}'}</strong> (only if you add them yourself).
              </span>
            </div>

            <div className="input-group">
              <label htmlFor="gt-phone">Phone / Account Info Details (Optional)</label>
              <div className="input-wrapper">
                <i className="fa-solid fa-phone input-icon"></i>
                <input
                  type="text"
                  id="gt-phone"
                  placeholder="e.g. 555-123-4567, USDT TRC20"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
            </div>

            {/* Withdrawal CMS Configuration Settings */}
            <div style={{ background: 'rgba(255,255,255,0.02)', padding: '0.75rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.05)', marginBottom: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <span style={{ fontSize: '0.75rem', color: '#fff', fontWeight: 'bold', display: 'block' }}>Show for player cashout</span>
                  <span style={{ fontSize: '0.6rem', color: 'var(--text-muted)' }}>
                    ON = this gateway appears in Withdraw. If none are ON, all deposit gateways show for cashout.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={isWithdrawActive}
                  onChange={(e) => setIsWithdrawActive(e.target.checked)}
                  style={{ width: '18px', height: '18px', cursor: 'pointer', accentColor: 'var(--gold-primary)', flexShrink: 0 }}
                />
              </div>

              {isWithdrawActive && (
                <div style={{ paddingLeft: '0.5rem', display: 'flex', flexDirection: 'column', gap: '0.4rem', borderLeft: '2px solid var(--gold-primary)', marginTop: '0.25rem' }}>
                  <span style={{ fontSize: '0.675rem', color: 'var(--text-muted)', display: 'block', marginBottom: '0.2rem' }}>Required Payout Fields from Player:</span>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.725rem', color: '#fff', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={requireNameOnTag}
                      onChange={(e) => setRequireNameOnTag(e.target.checked)}
                      style={{ accentColor: 'var(--gold-primary)' }}
                    />
                    Name on Payout Tag
                  </label>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.725rem', color: '#fff', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={requireTag}
                      onChange={(e) => setRequireTag(e.target.checked)}
                      style={{ accentColor: 'var(--gold-primary)' }}
                    />
                    Payout Tag/Address ($handle, email, etc.)
                  </label>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.725rem', color: '#fff', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={requirePhoneOnTag}
                      onChange={(e) => setRequirePhoneOnTag(e.target.checked)}
                      style={{ accentColor: 'var(--gold-primary)' }}
                    />
                    Linked Phone Number
                  </label>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.725rem', color: '#fff', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={requireEmailOnTag}
                      onChange={(e) => setRequireEmailOnTag(e.target.checked)}
                      style={{ accentColor: 'var(--gold-primary)' }}
                    />
                    Email Address
                  </label>
                </div>
              )}
            </div>

            {/* QR Graphic File Uploader — Available for all gateways including Cash App */}
            <div className="input-group">
              <label htmlFor="gt-qr-uploader">Upload QR Code Image Graphic (Optional for Cash App, Chime, etc.)</label>
              <div className="input-wrapper">
                <i className="fa-solid fa-qrcode input-icon"></i>
                <input
                  type="file"
                  id="gt-qr-uploader"
                  accept="image/*"
                  onChange={handleQrUpload}
                  style={{ border: 'none', background: 'none', color: '#fff', fontSize: '0.75rem', cursor: 'pointer', padding: '0.4rem 0', width: '100%' }}
                />
              </div>
              <span className="error-msg">{qrError}</span>
              {qrImage && (
                <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <div style={{ width: '40px', height: '40px', overflow: 'hidden', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.2)', background: '#fff' }}>
                    <img src={qrImage} alt="QR Preview" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                  </div>
                  <span style={{ fontSize: '0.7rem', color: '#4ade80', fontWeight: 'bold' }}>QR Code graphic selected.</span>
                  <button type="button" onClick={() => setQrImage('')} style={{ background: 'none', border: 'none', color: '#ef4444', fontSize: '0.7rem', cursor: 'pointer', marginLeft: 'auto' }}>Remove</button>
                </div>
              )}
            </div>

            <button type="submit" className="submit-btn" disabled={isSubmitting}>
              <span>{isSubmitting ? 'SAVING...' : (editGateway ? 'UPDATE GATEWAY' : 'SAVE GATEWAY')}</span>
              <div className="btn-glow"></div>
            </button>
          </form>
        </div>
      </div>
    </PanelModalBackdrop>
  );
}

// --- G) VIEW RECEIPT PROOF MODAL ---
// --- G) VIEW RECEIPT PROOF MODAL ---
export function ViewProofModal({ isOpen, onClose, proofUrl, proofMeta }) {
  const displayProofUrl =
    proofUrl && proofUrl !== 'LOADING' ? resolveProtectedMediaUrl(proofUrl) : proofUrl;
  const [enlarged, setEnlarged] = useState(false);
  const [copiedField, setCopiedField] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setEnlarged(false);
      setCopiedField('');
      setDownloadError('');
    }
  }, [isOpen]);

  const copyToClipboard = (text, fieldName) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(''), 2000);
  };

  if (!isOpen) return null;

  return (
    <>
      <PanelModalBackdrop onClick={onClose}>
        <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 'min(760px, 96vw)', width: '100%', border: '1px solid var(--gold-primary)' }}>
          <div className="modal-header">
            <h3>
              <i className="fa-solid fa-receipt gold-text"></i> Payment Verification & Receipt Inspector
            </h3>
            <button type="button" className="close-modal" onClick={onClose}>
              &times;
            </button>
          </div>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem', padding: '1.25rem' }}>
            
            {/* Auto Code & Sender Tag Verification Box */}
            {(proofMeta?.noteCode || proofMeta?.senderTag || proofMeta?.code || proofMeta?.gateway) && (
              <div style={{
                background: 'rgba(6, 8, 18, 0.95)',
                border: '1.5px solid rgba(255, 215, 0, 0.35)',
                borderRadius: '14px',
                padding: '0.85rem 1rem',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: '0.75rem',
                boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
                overflow: 'hidden'
              }}>
                {proofMeta.noteCode && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: 0 }}>
                    <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      <i className="fa-solid fa-hashtag" style={{ color: 'var(--cyan-primary)', marginRight: '4px' }} /> Auto Note Code:
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <span style={{
                        fontSize: '1.05rem',
                        color: 'var(--cyan-primary)',
                        fontWeight: 900,
                        fontFamily: 'monospace',
                        background: 'rgba(0, 240, 255, 0.1)',
                        padding: '0.25rem 0.6rem',
                        borderRadius: '8px',
                        border: '1px solid rgba(0, 240, 255, 0.3)',
                        wordBreak: 'break-word',
                        overflowWrap: 'anywhere'
                      }}>
                        {proofMeta.noteCode}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(proofMeta.noteCode, 'noteCode')}
                        className="btn-gold-glow"
                        style={{ padding: '0.25rem 0.55rem', fontSize: '0.68rem', fontWeight: 800, borderRadius: '6px', flexShrink: 0, whiteSpace: 'nowrap' }}
                      >
                        {copiedField === 'noteCode' ? 'COPIED!' : 'COPY'}
                      </button>
                    </div>
                  </div>
                )}

                {(proofMeta.senderTag || proofMeta.senderName) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: 0 }}>
                    <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      <i className="fa-solid fa-user-tag" style={{ color: '#ffd700', marginRight: '4px' }} /> Sender Tag / Name:
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <span style={{
                        fontSize: '0.92rem',
                        color: '#ffd700',
                        fontWeight: 800,
                        background: 'rgba(255, 215, 0, 0.1)',
                        padding: '0.25rem 0.6rem',
                        borderRadius: '8px',
                        border: '1px solid rgba(255, 215, 0, 0.3)',
                        wordBreak: 'break-word',
                        overflowWrap: 'anywhere',
                        maxWidth: '100%'
                      }}>
                        {proofMeta.senderTag || proofMeta.senderName}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(proofMeta.senderTag || proofMeta.senderName, 'senderTag')}
                        className="btn-gold-glow"
                        style={{ padding: '0.25rem 0.55rem', fontSize: '0.68rem', fontWeight: 800, borderRadius: '6px', flexShrink: 0, whiteSpace: 'nowrap' }}
                      >
                        {copiedField === 'senderTag' ? 'COPIED!' : 'COPY'}
                      </button>
                    </div>
                  </div>
                )}

                {proofMeta.gateway && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: 0 }}>
                    <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      <i className="fa-solid fa-credit-card" style={{ color: '#a855f7', marginRight: '4px' }} /> Gateway & Amount:
                    </span>
                    <div style={{ fontSize: '0.88rem', color: '#fff', fontWeight: 700, padding: '0.25rem 0' }}>
                      {proofMeta.gateway} {proofMeta.amount ? `• $${parseFloat(proofMeta.amount).toFixed(2)}` : ''}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Proof Screenshot Image */}
            <div style={{ width: '100%', minHeight: '180px', maxHeight: '62vh', overflowY: 'auto', borderRadius: '12px', background: '#090a10', border: '1px solid rgba(255,255,255,0.05)', padding: '0.25rem', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {displayProofUrl && displayProofUrl !== 'LOADING' ? (
                <img
                  src={displayProofUrl}
                  alt="Payment Screenshot Receipt proof"
                  onClick={() => setEnlarged(true)}
                  title="Click to enlarge"
                  style={{ width: '100%', height: 'auto', maxHeight: '60vh', display: 'block', borderRadius: '8px', objectFit: 'contain', cursor: 'zoom-in' }}
                />
              ) : (
                <div style={{ textAlign: 'center', padding: '2rem', opacity: 0.6 }}>
                  <i
                    className={`fa-solid ${proofUrl === 'LOADING' || !proofUrl ? 'fa-spinner fa-spin' : 'fa-image'}`}
                    style={{ fontSize: '2rem', color: 'var(--gold-primary)', marginBottom: '0.5rem', display: 'block' }}
                  />
                  <div style={{ fontSize: '0.75rem' }}>
                    {proofUrl === 'LOADING' || !proofUrl ? 'Loading receipt proof...' : 'No receipt image available.'}
                  </div>
                </div>
              )}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.25rem' }}>
              {displayProofUrl && displayProofUrl !== 'LOADING' ? (
                <button
                  type="button"
                  className="submit-btn"
                  disabled={downloading}
                  style={{ flex: '1 1 auto', margin: 0, background: 'linear-gradient(135deg, #22c55e 0%, #15803d 100%)' }}
                  onClick={async (e) => {
                    e.stopPropagation();
                    setDownloadError('');
                    setDownloading(true);
                    try {
                      const ok = await downloadProofImage(
                        displayProofUrl,
                        proofDownloadFilename(proofMeta || {}, 'screenshot')
                      );
                      if (!ok) setDownloadError('Could not save — try right-click the image → Save image.');
                    } finally {
                      setDownloading(false);
                    }
                  }}
                >
                  <i className="fa-solid fa-download" style={{ marginRight: '0.35rem' }} />
                  <span>{downloading ? 'Saving…' : 'Save screenshot'}</span>
                </button>
              ) : null}
              <button type="button" className="submit-btn" onClick={onClose} style={{ flex: '1 1 auto', margin: 0 }}>
                <span>CLOSE INSPECTOR</span>
              </button>
            </div>
            {downloadError ? (
              <p style={{ margin: '0.35rem 0 0', fontSize: '0.72rem', color: '#f87171' }}>{downloadError}</p>
            ) : null}
          </div>
        </div>
      </PanelModalBackdrop>
      {enlarged && displayProofUrl && displayProofUrl !== 'LOADING' ? (
        <ImageLightbox src={displayProofUrl} onClose={() => setEnlarged(false)} alt="Payment screenshot" />
      ) : null}
    </>
  );
}

// --- H) ADJUST BALANCE MODAL ---
export function AdjustBalanceModal({ isOpen, onClose, onAdjust, user }) {
  const [amount, setAmount] = useState('');
  const [adjType, setAdjType] = useState('credit'); // 'credit' | 'debit'
  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setAmount('');
      setAdjType('credit');
      setErrorMsg('');
      setIsSubmitting(false);
    }
  }, [isOpen]);

  if (!isOpen || !user) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    const amt = parseFloat(amount);
    if (isNaN(amt) || amt <= 0) {
      setErrorMsg('Please enter a valid amount greater than 0.');
      return;
    }

    setIsSubmitting(true);
    try {
      const currentCoins = parseFloat(user.coins || 0);
      const targetCoins = adjType === 'credit'
        ? currentCoins + amt
        : Math.max(0, currentCoins - amt);

      await onAdjust(user.email, targetCoins);
      onClose();
    } catch (err) {
      console.error(err);
      setErrorMsg('Failed to adjust player balance.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <PanelModalBackdrop onClick={onClose}>
      <div className="modal-content border-gold" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '400px', width: '90%' }}>
        <div className="modal-header">
          <h3>
            <i className="fa-solid fa-scale-unbalanced gold-text"></i> Adjust Player Balance
          </h3>
          <button type="button" className="close-modal" onClick={onClose}>
            &times;
          </button>
        </div>
        <div className="modal-body">
          <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
            Adjusting balance for player <strong style={{ color: '#fff' }}>{user.email}</strong>. <br />
            Current Balance: <strong style={{ color: 'var(--gold-primary)' }}>${parseFloat(user.coins || 0).toFixed(2)}</strong>
          </p>

          <form onSubmit={handleSubmit} noValidate>
            <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '1.25rem' }}>
              <label style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                padding: '0.6rem',
                background: adjType === 'credit' ? 'rgba(34, 197, 94, 0.1)' : '#0c0e17',
                border: adjType === 'credit' ? '1px solid #22c55e' : '1px solid rgba(255,255,255,0.05)',
                borderRadius: '8px',
                cursor: 'pointer',
                fontSize: '0.75rem',
                fontWeight: 'bold',
                color: adjType === 'credit' ? '#22c55e' : '#fff'
              }}>
                <input
                  type="radio"
                  name="adjType"
                  checked={adjType === 'credit'}
                  onChange={() => setAdjType('credit')}
                  style={{ marginBottom: '0.25rem' }}
                />
                Credit (Add)
              </label>

              <label style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                padding: '0.6rem',
                background: adjType === 'debit' ? 'rgba(239, 68, 68, 0.1)' : '#0c0e17',
                border: adjType === 'debit' ? '1px solid #ef4444' : '1px solid rgba(255,255,255,0.05)',
                borderRadius: '8px',
                cursor: 'pointer',
                fontSize: '0.75rem',
                fontWeight: 'bold',
                color: adjType === 'debit' ? '#ef4444' : '#fff'
              }}>
                <input
                  type="radio"
                  name="adjType"
                  checked={adjType === 'debit'}
                  onChange={() => setAdjType('debit')}
                  style={{ marginBottom: '0.25rem' }}
                />
                Debit (Deduct)
              </label>
            </div>

            <div className="input-group" style={{ marginBottom: '1.25rem' }}>
              <label htmlFor="adjust-amount">Adjustment Amount ($)</label>
              <div className="input-wrapper">
                <i className="fa-solid fa-coins input-icon"></i>
                <input
                  type="number"
                  id="adjust-amount"
                  placeholder="e.g. 50.00"
                  step="0.01"
                  value={amount}
                  onChange={(e) => { setAmount(e.target.value); setErrorMsg(''); }}
                  required
                />
              </div>
              <span className="error-msg">{errorMsg}</span>
            </div>

            <button type="submit" className="submit-btn" style={{ background: 'var(--gold-primary)', color: '#000', fontWeight: 'bold' }} disabled={isSubmitting}>
              <span>{isSubmitting ? 'UPDATING BALANCE...' : 'CONFIRM ADJUSTMENT'}</span>
              <div className="btn-glow"></div>
            </button>
          </form>
        </div>
      </div>
    </PanelModalBackdrop>
  );
}

// --- I) ADMIN RESET PASSWORD MODAL ---
export function AdminResetPasswordModal({ isOpen, onClose, onReset, user }) {
  const [newPassword, setNewPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setNewPassword('');
      setErrorMsg('');
      setIsSubmitting(false);
    }
  }, [isOpen]);

  if (!isOpen || !user) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (newPassword.trim().length < 4) {
      setErrorMsg('Password must be at least 4 characters long.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onReset(user.email, newPassword.trim());
      onClose();
    } catch (err) {
      console.error(err);
      setErrorMsg('Failed to update player password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <PanelModalBackdrop onClick={onClose}>
      <div className="modal-content border-gold" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '400px', width: '90%' }}>
        <div className="modal-header">
          <h3>
            <i className="fa-solid fa-key gold-text"></i> Reset Player Password
          </h3>
          <button type="button" className="close-modal" onClick={onClose}>
            &times;
          </button>
        </div>
        <div className="modal-body">
          <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '1.25rem' }}>
            Setting a new password for player <strong style={{ color: '#fff' }}>{user.email}</strong>.
          </p>

          <form onSubmit={handleSubmit} noValidate>
            <div className="input-group" style={{ marginBottom: '1.5rem' }}>
              <label htmlFor="reset-new-password">New Login Password</label>
              <div className="input-wrapper">
                <i className="fa-solid fa-lock input-icon"></i>
                <input
                  type="text"
                  id="reset-new-password"
                  placeholder="Enter new password..."
                  value={newPassword}
                  onChange={(e) => { setNewPassword(e.target.value); setErrorMsg(''); }}
                  required
                />
              </div>
              <span className="error-msg">{errorMsg}</span>
            </div>

            <button type="submit" className="submit-btn" style={{ background: 'var(--gold-primary)', color: '#000', fontWeight: 'bold' }} disabled={isSubmitting}>
              <span>{isSubmitting ? 'SAVING PASSWORD...' : 'OVERWRITE PASSWORD'}</span>
              <div className="btn-glow"></div>
            </button>
          </form>
        </div>
      </div>
    </PanelModalBackdrop>
  );
}
