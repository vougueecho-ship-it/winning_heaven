'use client';

import PanelModalBackdrop from '../PanelModalBackdrop';
import ChristmasOffersPanel from './ChristmasOffersPanel';

export default function ChristmasOffersModal({
  isOpen,
  onClose,
  frontendSettings,
  currentUser,
  onOpenDeposit,
  onOpenAuth,
  showToast
}) {
  if (!isOpen) return null;

  return (
    <PanelModalBackdrop onClose={onClose}>
      <div className="christmas-offers-modal">
        <div className="christmas-offers-modal-head">
          <h2>🎄 Christmas Deposit Offers</h2>
          <button type="button" onClick={onClose} aria-label="Close">
            <i className="fa-solid fa-xmark" />
          </button>
        </div>
        <ChristmasOffersPanel
          compact
          frontendSettings={frontendSettings}
          currentUser={currentUser}
          onOpenDeposit={() => {
            onClose?.();
            onOpenDeposit?.();
          }}
          onOpenAuth={onOpenAuth}
          showToast={showToast}
        />
      </div>
    </PanelModalBackdrop>
  );
}