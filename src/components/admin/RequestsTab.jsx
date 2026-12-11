'use client';

import PanelModalBackdrop from '../PanelModalBackdrop';
import React, { useState, useEffect } from 'react';
import usePollingSWR from '../../hooks/usePollingSWR';
import { POLL } from '../../lib/pollingConfig';
import { formatDeviceDateTime } from '../../lib/formatDateTime';
import { getStaffAuditEmail } from '../../lib/adminEnvPublic';

let memoryRequestsCache = {};

function getInitialRequestsData(status) {
  const key = status || 'ALL';
  if (memoryRequestsCache[key]) return memoryRequestsCache[key];
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(`admin_requests_cache_${key}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        memoryRequestsCache[key] = parsed;
        return parsed;
      }
    } catch (e) {}
  }
  return undefined;
}

export default function RequestsTab({ adminUser, onApproveRequest, completedActionIds = {}, processingIds, wrapAction }) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('PENDING,READY,REJECTED');
  const [initialFallback] = useState(() => getInitialRequestsData('PENDING,READY,REJECTED'));
  const limit = 15;

  // Add Manual Account States
  const [addAccountModalOpen, setAddAccountModalOpen] = useState(false);
  const [selectedPlayerEmail, setSelectedPlayerEmail] = useState('');
  const [selectedGameTitle, setSelectedGameTitle] = useState('');
  const [customUsername, setCustomUsername] = useState('');
  const [customPassword, setCustomPassword] = useState('');
  const [playerSearchQuery, setPlayerSearchQuery] = useState('');
  const [playerDropdownOpen, setPlayerDropdownOpen] = useState(false);
  const [playersList, setPlayersList] = useState([]);
  const [gamesList, setGamesList] = useState([]);
  const [isExistingAccount, setIsExistingAccount] = useState(false);
  const [isUpdatingCreds, setIsUpdatingCreds] = useState(false);

  // Cancel / reject request modal
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [requestToCancel, setRequestToCancel] = useState(null);
  /** 'cancel' = approve flow; 'reject_credentials' = pending row waiting for credentials */
  const [cancelModalMode, setCancelModalMode] = useState('cancel');
  const [cancelReason, setCancelReason] = useState('Cancelled by admin');
  const [isCancelling, setIsCancelling] = useState(false);

  const [credsInput, setCredsInput] = useState({});
  const [savingCredsId, setSavingCredsId] = useState(null);

  const cleanRoles = (adminUser?.role || '').toLowerCase().split(',').map(r => r.trim());
  const canUpdateCredentials = cleanRoles.some(r => ['admin', 'operation_admin', 'coins_admin', 'distributor'].includes(r));

  // Check for existing game account and pre-fill credentials
  useEffect(() => {
    if (selectedPlayerEmail && selectedGameTitle) {
      fetch(
        `/api/game-accounts?email=${encodeURIComponent(selectedPlayerEmail)}&adminRole=${encodeURIComponent(adminUser?.role || '')}`
      )
        .then(res => res.json())
        .then(data => {
          if (data.success && data.gameAccounts) {
            const match = data.gameAccounts.find(
              acc => acc.gameTitle.toLowerCase() === selectedGameTitle.toLowerCase()
            );
            if (match) {
              setCustomUsername(match.username || '');
              setCustomPassword(match.password || '');
              setIsExistingAccount(true);
            } else {
              setIsExistingAccount(false);
              // Auto-generate username & password
              const prefix = selectedPlayerEmail.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '');
              const randomSuf = Math.floor(100 + Math.random() * 900);
              setCustomUsername(`${prefix}${randomSuf}`);

              const charSet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
              let randPass = '';
              for (let i = 0; i < 8; i++) {
                randPass += charSet.charAt(Math.floor(Math.random() * charSet.length));
              }
              setCustomPassword(randPass);
            }
          }
        })
        .catch(err => console.error('Error fetching game account details:', err));
    } else {
      setIsExistingAccount(false);
    }
  }, [selectedPlayerEmail, selectedGameTitle]);

  const looksLikeEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());

  const handleSelectPlayer = (email) => {
    const clean = String(email || '').toLowerCase().trim();
    setSelectedPlayerEmail(clean);
    setPlayerSearchQuery(clean);
    setPlayerDropdownOpen(false);
  };

  const resolvePlayerEmail = () => {
    const selected = String(selectedPlayerEmail || '').toLowerCase().trim();
    if (selected) return selected;
    const typed = String(playerSearchQuery || '').toLowerCase().trim();
    return looksLikeEmail(typed) ? typed : '';
  };

  const handleAddAccountSubmit = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (isUpdatingCreds) return;

    const playerEmail = resolvePlayerEmail();
    if (!playerEmail) {
      alert('Please select a player from the list, or type a full Gmail address.');
      return;
    }
    if (!selectedGameTitle) {
      alert('Please select a casino game.');
      return;
    }
    if (!customUsername.trim() || !customPassword.trim()) {
      alert('Please enter game username and password.');
      return;
    }

    // Keep state in sync if staff typed the email instead of picking from dropdown
    if (playerEmail !== selectedPlayerEmail) {
      setSelectedPlayerEmail(playerEmail);
    }

    setIsUpdatingCreds(true);
    try {
      const response = await fetch('/api/game-accounts', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameTitle: selectedGameTitle,
          userEmail: playerEmail,
          username: customUsername.trim(),
          password: customPassword.trim(),
          markRequestReady: true,
          processedBy: adminUser?.email || ''
        })
      });
      let resData = {};
      try {
        resData = await response.json();
      } catch {
        resData = {};
      }
      if (response.ok && resData.success) {
        alert('Game account successfully created/allotted!');
        setAddAccountModalOpen(false);
        setSelectedPlayerEmail('');
        setSelectedGameTitle('');
        setCustomUsername('');
        setCustomPassword('');
        setPlayerSearchQuery('');
        setIsExistingAccount(false);
        mutate();
      } else {
        alert(resData.message || `Failed to create/allot game account. (${response.status})`);
      }
    } catch (err) {
      console.error(err);
      alert('Error creating game account. Check internet and try again.');
    } finally {
      setIsUpdatingCreds(false);
    }
  };

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 400);
    return () => clearTimeout(handler);
  }, [search]);

  useEffect(() => {
    if (addAccountModalOpen) {
      fetch('/api/games')
        .then(res => res.json())
        .then(data => {
          if (data.success) {
            setGamesList(data.games || []);
          }
        })
        .catch(err => console.error('Fetch games error:', err));
    }
  }, [addAccountModalOpen]);

  useEffect(() => {
    if (addAccountModalOpen) {
      const controller = new AbortController();
      const delayDebounceFn = setTimeout(() => {
        fetch(`/api/users?limit=50&search=${encodeURIComponent(playerSearchQuery)}&adminDistributorId=${adminUser?.distributorId || ''}`, { signal: controller.signal })
          .then(res => res.json())
          .then(data => {
            if (data.success) {
              setPlayersList(data.users || []);
            }
          })
          .catch(err => {
            if (err.name !== 'AbortError') {
              console.error('Fetch users error:', err);
            }
          });
      }, 300);

      return () => {
        clearTimeout(delayDebounceFn);
        controller.abort();
      };
    }
  }, [playerSearchQuery, addAccountModalOpen]);

  // SWR: pending requests first, then created (READY) accounts, or filtered status
  const { data, error, mutate } = usePollingSWR(
    `/api/account-requests?status=${statusFilter}&page=${page}&limit=${limit}&search=${encodeURIComponent(debouncedSearch)}&adminRole=${adminUser?.role || ''}&adminDistributorId=${adminUser?.distributorId || ''}&adminEmail=${encodeURIComponent(adminUser?.email || '')}`,
    POLL.QUEUES,
    { keepPreviousData: true, fallbackData: initialFallback }
  );

  useEffect(() => {
    if (data && page === 1 && !debouncedSearch) {
      const key = statusFilter || 'ALL';
      memoryRequestsCache[key] = data;
      try {
        localStorage.setItem(`admin_requests_cache_${key}`, JSON.stringify(data));
      } catch (e) {}
    }
  }, [data, page, debouncedSearch, statusFilter]);

  const requests = (data?.accountRequests || []).filter((r) => !completedActionIds[r.id]);
  const totalRequests = data?.totalRequests || 0;
  const totalPages = data?.totalPages || 1;

  const handleApprove = async (reqItem) => {
    // Approve action wrapper handles state modifications
    await onApproveRequest(reqItem);
    mutate(); // instantly refresh list
  };

  const rowNeedsCredentials = (req) => {
    if (req.status !== 'PENDING') return false;
    if (req.needsCredentials || req.freeplayPending) return true;
    const accounts = req.existingAccounts || [];
    const title = String(req.gameTitle || '').trim().toLowerCase();
    const match = accounts.find((a) => String(a.gameTitle || '').trim().toLowerCase() === title);
    if (!match) return true;
    return !String(match.username || '').trim() || !String(match.password || '').trim();
  };

  const handleSaveCredentials = async (reqItem) => {
    const reqKey = String(reqItem?.id ?? '');
    const fields = credsInput[reqKey] || credsInput[reqItem.id] || {};
    const username = (fields.username || '').trim();
    const password = (fields.password || '').trim();

    if (!reqKey || reqKey.startsWith('account-')) {
      alert('This row is not a pending credentials task.');
      return;
    }
    if (!username || !password) {
      alert('Please enter both username and password.');
      return;
    }

    setSavingCredsId(reqItem.id);
    try {
      const response = await fetch('/api/account-requests', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: reqKey,
          status: 'READY',
          gameAccountUsername: username,
          gameAccountPassword: password,
          processedBy: adminUser?.email || getStaffAuditEmail(),
          adminEmail: adminUser?.email || ''
        })
      });
      const result = await response.json();
      if (response.ok && result.success) {
        setCredsInput((prev) => {
          const next = { ...prev };
          delete next[reqKey];
          delete next[reqItem.id];
          return next;
        });
        mutate();
      } else {
        alert(result.message || 'Failed to save credentials.');
      }
    } catch (err) {
      console.error(err);
      alert('Error saving credentials.');
    } finally {
      setSavingCredsId(null);
    }
  };

  const handleCancelClick = (reqItem, mode = 'cancel') => {
    setCancelModalMode(mode);
    setRequestToCancel(reqItem);
    setCancelReason(mode === 'reject_credentials' ? '' : 'Cancelled by admin');
    setCancelModalOpen(true);
  };

  const handleConfirmCancel = async () => {
    if (!requestToCancel) return;
    const trimmedReason = cancelReason.trim();
    if (cancelModalMode === 'reject_credentials' && !trimmedReason) {
      alert('Please enter a rejection reason — the player will see this note.');
      return;
    }
    setIsCancelling(true);
    try {
      const response = await fetch('/api/account-requests', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: requestToCancel.id,
          status: 'REJECTED',
          rejectionReason: trimmedReason || 'Cancelled by admin',
          processedBy: adminUser?.email || getStaffAuditEmail(),
          adminEmail: adminUser?.email || ''
        })
      });
      const resData = await response.json();
      if (response.ok && resData.success) {
        setCancelModalOpen(false);
        setRequestToCancel(null);
        setCancelModalMode('cancel');
        mutate(); // Refresh the list instantly
      } else {
        alert(resData.message || 'Failed to cancel account request.');
      }
    } catch (err) {
      console.error('Cancel request error:', err);
      alert('Error cancelling request. Please check internet connection.');
    } finally {
      setIsCancelling(false);
    }
  };

  const handleEditGameAccount = (email, gameTitle) => {
    setSelectedPlayerEmail(email);
    setSelectedGameTitle(gameTitle);
    setPlayerSearchQuery(email);
    setAddAccountModalOpen(true);
  };

  const handleDeleteGameAccount = async (email, gameTitle) => {
    if (!window.confirm(`Are you sure you want to delete the game credentials for ${gameTitle} of player ${email}?`)) {
      return;
    }
    try {
      const response = await fetch(`/api/game-accounts?userEmail=${encodeURIComponent(email)}&gameTitle=${encodeURIComponent(gameTitle)}`, {
        method: 'DELETE'
      });
      const resData = await response.json();
      if (resData.success) {
        alert('Game credentials deleted successfully!');
        mutate(); // Refresh the list
      } else {
        alert(resData.message || 'Failed to delete game credentials.');
      }
    } catch (err) {
      console.error(err);
      alert('Error deleting game credentials.');
    }
  };

  const handlePrevPage = () => {
    if (page > 1) setPage(page - 1);
  };

  const handleNextPage = () => {
    if (page < totalPages) setPage(page + 1);
  };

  const isLoading = !data && !error;

  return (
    <section className="admin-section-card" style={{ animation: 'fade-in 0.2s ease-out' }}>
      <div className="section-card-header" style={{ marginBottom: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div>
            <h3 style={{ margin: 0 }}><i className="fa-solid fa-user-plus gold-text"></i> Game Account Requests &amp; Created Accounts</h3>
            <span className="game-tap-tip" style={{ display: 'block', marginTop: '0.25rem' }}>Pending requests stay on top · created accounts below</span>
          </div>
          {canUpdateCredentials && (
            <button
              onClick={() => setAddAccountModalOpen(true)}
              className="submit-btn"
              style={{
                margin: 0,
                width: 'auto',
                padding: '0.55rem 1.25rem',
                background: 'var(--gold-primary)',
                color: '#000',
                fontWeight: 'bold',
                fontSize: '0.8rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                borderRadius: '8px'
              }}
            >
              <i className="fa-solid fa-key"></i> Add Account
            </button>
          )}
        </div>
      </div>
      
      {/* Search & Filter Toolbar */}
      <div style={{ display: 'flex', gap: '0.75rem', width: '100%', flexWrap: 'wrap', alignItems: 'center', marginBottom: '1.25rem' }}>
        <div className="input-wrapper search-wrapper" style={{ background: '#0b0d16', flex: 1, minWidth: '260px', height: '42px', margin: 0 }}>
          <i className="fa-solid fa-magnifying-glass input-icon"></i>
          <input
            type="text"
            placeholder="Search requests by email or game portal..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
          <label htmlFor="requests-status-filter" style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: 600, whiteSpace: 'nowrap' }}>
            <i className="fa-solid fa-filter" style={{ color: 'var(--gold-primary)', marginRight: '4px' }}></i> Status:
          </label>
          <select
            id="requests-status-filter"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            style={{
              background: '#0b0d16',
              color: 'var(--gold-primary)',
              border: '1px solid rgba(255,215,0,0.3)',
              padding: '0 0.85rem',
              height: '42px',
              borderRadius: '8px',
              fontSize: '0.78rem',
              fontWeight: 'bold',
              cursor: 'pointer',
              outline: 'none'
            }}
          >
            <option value="PENDING,READY,REJECTED" style={{ background: '#0a0e1a', color: '#38bdf8' }}>ALL (Pending on top)</option>
            <option value="PENDING" style={{ background: '#0a0e1a', color: '#fff' }}>PENDING (Requires Action)</option>
            <option value="READY" style={{ background: '#0a0e1a', color: '#22c55e' }}>READY / APPROVED</option>
            <option value="REJECTED" style={{ background: '#0a0e1a', color: '#ef4444' }}>REJECTED</option>
          </select>
        </div>
      </div>

      <div className="table-responsive">
        <table className="admin-table">
          <thead>
            <tr>
              <th>#</th>
              <th>PLAYER NAME</th>
              <th>PLAYER EMAIL</th>
              <th>REQUESTED GAME</th>
              <th>GAME ACCOUNT</th>
              <th>REQUEST TIMESTAMP</th>
              <th>STATUS</th>
              <th>ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan="8" className="text-center text-muted" style={{ padding: '2rem' }}>
                  <i className="fa-solid fa-spinner fa-spin" style={{ color: 'var(--gold-primary)', marginRight: '6px' }}></i> Loading requests...
                </td>
              </tr>
            ) : requests.length === 0 ? (
              <tr>
                <td colSpan="8" className="text-center text-muted" style={{ padding: '2rem' }}>
                  No pending requests or created accounts match criteria.
                </td>
              </tr>
            ) : (
              requests.map((req, idx) => (
                <tr key={req.id}>
                  <td data-label="#">{(page - 1) * limit + idx + 1}</td>
                  <td data-label="Player Name">
                    <strong style={{ color: '#fff', fontSize: '0.825rem', fontFamily: 'var(--font-heading)' }}>
                      {req.userName || '—'}
                    </strong>
                  </td>
                  <td data-label="Player Email">
                    <span style={{ color: 'var(--cyan-primary, #00f0ff)', fontSize: '0.775rem', fontFamily: 'monospace', fontWeight: 600 }}>
                      {req.userEmail || '—'}
                    </span>
                  </td>
                  <td data-label="Requested Game">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', alignItems: 'flex-start' }}>
                      <span className="admin-badge-preview b-hot">{req.gameTitle}</span>
                      {req.freeplayPending && (
                        <span style={{
                          fontSize: '0.62rem',
                          fontWeight: 800,
                          color: '#00e676',
                          background: 'rgba(0, 230, 118, 0.12)',
                          border: '1px solid rgba(0, 230, 118, 0.35)',
                          padding: '0.15rem 0.4rem',
                          borderRadius: '4px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem'
                        }}>
                          <i className="fa-solid fa-gift" />
                          <span>FREEPLAY ATTACHED</span>
                        </span>
                      )}
                      {req.needsCredentials && req.coinsApprovedAt && (
                        <span style={{
                          fontSize: '0.62rem',
                          fontWeight: 800,
                          color: '#fbbf24',
                          background: 'rgba(251, 191, 36, 0.12)',
                          border: '1px solid rgba(251, 191, 36, 0.35)',
                          padding: '0.15rem 0.4rem',
                          borderRadius: '4px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem'
                        }}>
                          <i className="fa-solid fa-key" />
                          <span>SET CREDENTIALS</span>
                        </span>
                      )}
                    </div>
                  </td>
                  <td data-label="Game Account">
                    {(() => {
                      const accounts = req.existingAccounts || [];
                      const requestedTitle = String(req.gameTitle || '').trim();
                      const match =
                        requestedTitle && requestedTitle !== '—'
                          ? accounts.find((acc) => acc.gameTitle === requestedTitle) ||
                            accounts.find(
                              (acc) =>
                                String(acc.gameTitle || '').toLowerCase() === requestedTitle.toLowerCase()
                            )
                          : null;

                      const username =
                        match?.username ||
                        req.gameAccountUsername ||
                        '';

                      if (rowNeedsCredentials(req)) {
                        const reqKey = String(req.id ?? '');
                        const draft = credsInput[reqKey] || credsInput[req.id] || {};
                        return (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', minWidth: '140px' }}>
                            <input
                              type="text"
                              placeholder="Username"
                              autoComplete="off"
                              value={draft.username || ''}
                              onChange={(e) => setCredsInput((prev) => ({
                                ...prev,
                                [reqKey]: { ...(prev[reqKey] || {}), username: e.target.value }
                              }))}
                              className="admin-input"
                              style={{ fontSize: '0.72rem', padding: '0.35rem 0.5rem' }}
                            />
                            <input
                              type="text"
                              placeholder="Password"
                              autoComplete="off"
                              value={draft.password || ''}
                              onChange={(e) => setCredsInput((prev) => ({
                                ...prev,
                                [reqKey]: { ...(prev[reqKey] || {}), password: e.target.value }
                              }))}
                              className="admin-input"
                              style={{ fontSize: '0.72rem', padding: '0.35rem 0.5rem' }}
                            />
                          </div>
                        );
                      }

                      if (username) {
                        return <span className="requests-account-username">{username}</span>;
                      }

                      if (requestedTitle && requestedTitle !== '—') {
                        return <span className="requests-games-empty">No account yet</span>;
                      }

                      if (accounts.length > 0) {
                        return (
                          <div className="requests-games-list-stack">
                            {accounts.map((acc, accIdx) => (
                              <span key={`${acc.gameTitle}-${accIdx}`} className="requests-account-username">
                                {acc.username || '—'}
                              </span>
                            ))}
                          </div>
                        );
                      }

                      return <span className="requests-games-empty">No game accounts yet</span>;
                    })()}
                  </td>
                  <td data-label="Timestamp">{formatDeviceDateTime(req.createdAt, req.date)}</td>
                  <td data-label="Status">
                    <span className={`admin-badge-preview b-${req.status.toLowerCase() === 'ready' ? 'ready' : req.status.toLowerCase()}`}>
                      {req.status}
                    </span>
                  </td>
                  <td data-label="Actions">
                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                      {req.status === 'PENDING' && rowNeedsCredentials(req) && (
                        <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            disabled={savingCredsId === req.id}
                            onClick={() => handleSaveCredentials(req)}
                            className="submit-btn"
                            style={{
                              margin: 0,
                              padding: '0.4rem 0.85rem',
                              width: 'auto',
                              display: 'inline-flex',
                              gap: '0.4rem',
                              alignItems: 'center',
                              background: 'var(--gold-primary)',
                              color: '#111',
                              fontWeight: 800
                            }}
                          >
                            {savingCredsId === req.id ? <i className="fa-solid fa-spinner fa-spin" /> : <i className="fa-solid fa-floppy-disk" />}
                            <span style={{ fontSize: '0.7rem' }}>{savingCredsId === req.id ? 'Saving…' : 'Save credentials'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={savingCredsId === req.id}
                            onClick={() => handleCancelClick(req, 'reject_credentials')}
                            className="action-row-btn"
                            style={{
                              margin: 0,
                              padding: '0.4rem 0.85rem',
                              width: 'auto',
                              display: 'inline-flex',
                              gap: '0.35rem',
                              alignItems: 'center',
                              background: '#ef4444',
                              color: '#fff',
                              fontSize: '0.7rem',
                              borderRadius: '6px',
                              cursor: savingCredsId === req.id ? 'not-allowed' : 'pointer',
                              border: 'none',
                              opacity: savingCredsId === req.id ? 0.6 : 1
                            }}
                            title="Reject request — player will see your note"
                          >
                            <i className="fa-solid fa-ban" />
                            <span>Reject</span>
                          </button>
                        </div>
                      )}

                      {req.status === 'PENDING' && !rowNeedsCredentials(req) && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                          <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                            <button
                              disabled={processingIds[req.id]}
                              onClick={wrapAction(req.id, () => handleApprove(req))}
                              className="submit-btn"
                              style={{
                                margin: 0,
                                padding: '0.4rem 0.85rem',
                                width: 'auto',
                                display: 'inline-flex',
                                gap: '0.4rem',
                                alignItems: 'center',
                                opacity: processingIds[req.id] ? 0.6 : 1,
                                background: '#22c55e'
                              }}
                            >
                              {processingIds[req.id] ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-user-check"></i>}
                              <span style={{ fontSize: '0.7rem' }}>
                                {processingIds[req.id] ? 'Approving...' : 'Approve'}
                              </span>
                            </button>

                            <button
                              disabled={processingIds[req.id]}
                              onClick={() => handleCancelClick(req)}
                              className="action-row-btn"
                              style={{
                                margin: 0,
                                padding: '0.4rem 0.85rem',
                                width: 'auto',
                                display: 'inline-flex',
                                gap: '0.35rem',
                                alignItems: 'center',
                                background: '#ef4444',
                                color: '#fff',
                                fontSize: '0.7rem',
                                borderRadius: '6px',
                                cursor: 'pointer',
                                border: 'none'
                              }}
                              title="Cancel Account Request"
                            >
                              <i className="fa-solid fa-xmark"></i>
                              <span>Cancel</span>
                            </button>
                          </div>

                          {req.distributorType === 'B' && (
                            <span style={{ fontSize: '0.6rem', color: '#3b82f6', display: 'block', textAlign: 'center' }}>
                              Managed by {req.distributorName || 'Distributor'}
                            </span>
                          )}
                        </div>
                      )}
                      
                      {req.status === 'READY' && req.gameTitle && req.gameTitle !== '—' && (
                        <div style={{ display: 'flex', gap: '0.35rem' }}>
                          <button
                            onClick={() => handleEditGameAccount(req.userEmail, req.gameTitle)}
                            className="action-row-btn btn-edit"
                            style={{ background: '#3b82f6', color: '#fff', padding: '0.35rem 0.65rem', margin: 0, width: 'auto', fontSize: '0.65rem', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                            title="Edit Credentials"
                          >
                            <i className="fa-solid fa-pen-to-square"></i> Edit
                          </button>
                          {canUpdateCredentials && (
                            <button
                              onClick={() => handleDeleteGameAccount(req.userEmail, req.gameTitle)}
                              className="action-row-btn"
                              style={{ background: '#ef4444', color: '#fff', padding: '0.35rem 0.65rem', margin: 0, width: 'auto', fontSize: '0.65rem', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                              title="Delete Credentials"
                            >
                              <i className="fa-solid fa-trash"></i>
                            </button>
                          )}
                        </div>
                      )}

                      {req.status === 'READY' && (!req.gameTitle || req.gameTitle === '—') && req.existingAccounts?.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                          {req.existingAccounts.map((acc, i) => (
                            <button
                              key={`${acc.gameTitle}-edit-${i}`}
                              onClick={() => handleEditGameAccount(req.userEmail, acc.gameTitle)}
                              className="action-row-btn btn-edit"
                              style={{ background: '#3b82f6', color: '#fff', padding: '0.3rem 0.55rem', margin: 0, width: 'auto', fontSize: '0.6rem' }}
                              title={`Edit ${acc.gameTitle}`}
                            >
                              <i className="fa-solid fa-pen-to-square"></i> {acc.gameTitle}
                            </button>
                          ))}
                        </div>
                      )}

                      {req.status === 'REJECTED' && (
                        <span style={{ fontSize: '0.72rem', color: '#ef4444', fontStyle: 'italic', maxWidth: '180px', display: 'inline-block' }}>
                          <i className="fa-solid fa-ban" style={{ marginRight: '4px' }}></i>
                          {req.rejectionReason || 'Rejected'}
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.5rem', padding: '0 0.5rem' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Showing page {page} of {totalPages} ({totalRequests} entries)
          </span>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              onClick={handlePrevPage}
              disabled={page === 1}
              className="action-row-btn"
              style={{ width: 'auto', padding: '0.4rem 0.8rem', fontSize: '0.7rem', opacity: page === 1 ? 0.4 : 1, cursor: page === 1 ? 'not-allowed' : 'pointer' }}
            >
              &larr; Prev
            </button>
            <button
              onClick={handleNextPage}
              disabled={page === totalPages}
              className="action-row-btn"
              style={{ width: 'auto', padding: '0.4rem 0.8rem', fontSize: '0.7rem', opacity: page === totalPages ? 0.4 : 1, cursor: page === totalPages ? 'not-allowed' : 'pointer' }}
            >
              Next &rarr;
            </button>
          </div>
        </div>
      )}
      {/* ADD ACCOUNT / ALLOT CREDENTIALS MANUALLY MODAL */}
      {addAccountModalOpen && (
        <PanelModalBackdrop onClick={() => setAddAccountModalOpen(false)}>
          <div className="modal-content border-gold" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '480px', width: '95%' }}>
            <div className="modal-header">
              <h3>
                <i className="fa-solid fa-key gold-text"></i> Create / Allot Game Account
              </h3>
              <button type="button" className="close-modal" onClick={() => setAddAccountModalOpen(false)}>
                &times;
              </button>
            </div>
            <div className="modal-body">
              <form onSubmit={handleAddAccountSubmit} noValidate>
                {/* Search Player Dropdown (Select2 Style) */}
                <div className="input-group" style={{ position: 'relative' }}>
                  <label htmlFor="select-player">Search Player (Gmail)</label>
                  <div className="input-wrapper">
                    <i className="fa-solid fa-user input-icon"></i>
                    <input
                      type="text"
                      id="select-player"
                      placeholder="Type player name or email to search..."
                      value={playerSearchQuery}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPlayerSearchQuery(val);
                        setPlayerDropdownOpen(true);
                        const trimmed = val.trim();
                        if (!trimmed) {
                          setSelectedPlayerEmail('');
                        } else if (looksLikeEmail(trimmed)) {
                          // Typing full email is enough — no need to tap dropdown row
                          setSelectedPlayerEmail(trimmed.toLowerCase());
                        }
                      }}
                      onFocus={() => setPlayerDropdownOpen(true)}
                      onBlur={() => {
                        const typed = String(playerSearchQuery || '').toLowerCase().trim();
                        if (looksLikeEmail(typed)) {
                          setSelectedPlayerEmail(typed);
                        }
                        setTimeout(() => setPlayerDropdownOpen(false), 200);
                      }}
                      required
                    />
                  </div>
                  
                  {playerDropdownOpen && playersList.length > 0 && (
                    <div style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      background: '#0d0f1a',
                      border: '1px solid rgba(255,215,0,0.3)',
                      borderRadius: '8px',
                      maxHeight: '180px',
                      overflowY: 'auto',
                      zIndex: 1050,
                      marginTop: '0.25rem',
                      boxShadow: '0 10px 25px rgba(0,0,0,0.5)'
                    }}>
                      {playersList.map((player) => (
                        <div
                          key={player.email}
                          onClick={() => handleSelectPlayer(player.email)}
                          style={{
                            padding: '0.55rem 0.85rem',
                            cursor: 'pointer',
                            borderBottom: '1px solid rgba(255,255,255,0.03)',
                            fontSize: '0.75rem',
                            color: '#fff',
                            transition: 'background 0.2s ease',
                          }}
                          onMouseEnter={(e) => e.target.style.background = 'rgba(255,215,0,0.1)'}
                          onMouseLeave={(e) => e.target.style.background = 'none'}
                        >
                          <strong>{player.name}</strong> ({player.email})
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Game Selection Dropdown */}
                <div className="input-group">
                  <label htmlFor="select-game">Select Casino Game</label>
                  <div className="input-wrapper">
                    <i className="fa-solid fa-gamepad input-icon"></i>
                    <select
                      id="select-game"
                      value={selectedGameTitle}
                      onChange={(e) => setSelectedGameTitle(e.target.value)}
                      style={{
                        width: '100%',
                        background: 'none',
                        border: 'none',
                        color: '#fff',
                        fontSize: '0.75rem',
                        padding: '0.6rem 0.5rem 0.6rem 2.25rem',
                        outline: 'none',
                        cursor: 'pointer',
                        appearance: 'none',
                      }}
                      required
                    >
                      <option value="" style={{ background: '#0a0e1c', color: 'var(--text-muted)' }}>-- Choose Game Portal --</option>
                      {gamesList.map((game) => (
                        <option key={game.id} value={game.title} style={{ background: '#0a0e1c', color: '#fff' }}>
                          {game.title}
                        </option>
                      ))}
                    </select>
                    <i className="fa-solid fa-chevron-down" style={{ position: 'absolute', right: '0.85rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', fontSize: '0.65rem', opacity: 0.5 }}></i>
                  </div>
                </div>

                {/* Username */}
                <div className="input-group">
                  <label htmlFor="custom-username" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>Game Username</span>
                    {isExistingAccount && (
                      <span style={{ fontSize: '0.625rem', color: '#10b981', background: 'rgba(16,185,129,0.1)', padding: '0.15rem 0.4rem', borderRadius: '4px', border: '1px solid rgba(16,185,129,0.2)' }}>
                        Existing Account Found
                      </span>
                    )}
                  </label>
                  <div className="input-wrapper">
                    <i className="fa-solid fa-user-tag input-icon"></i>
                    <input
                      type="text"
                      id="custom-username"
                      placeholder="Username for player..."
                      value={customUsername}
                      onChange={(e) => setCustomUsername(e.target.value)}
                      required
                    />
                  </div>
                </div>

                {/* Password */}
                <div className="input-group" style={{ marginBottom: '1.5rem' }}>
                  <label htmlFor="custom-password">Game Password</label>
                  <div className="input-wrapper">
                    <i className="fa-solid fa-lock input-icon"></i>
                    <input
                      type="text"
                      id="custom-password"
                      placeholder="Password for player..."
                      value={customPassword}
                      onChange={(e) => setCustomPassword(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="submit-btn"
                  style={{
                    background: 'linear-gradient(135deg, #ffc800 0%, #e6a100 100%)',
                    color: '#111',
                    fontWeight: 'bold',
                    opacity: isUpdatingCreds ? 0.7 : 1,
                    cursor: isUpdatingCreds ? 'wait' : 'pointer'
                  }}
                  disabled={isUpdatingCreds}
                >
                  {isUpdatingCreds ? 'SAVING...' : isExistingAccount ? 'UPDATE GAME ACCOUNT' : 'CREATE GAME ACCOUNT'}
                </button>
              </form>
            </div>
          </div>
        </PanelModalBackdrop>
      )}

      {/* Confirmation Modal for Cancelling Account Request */}
      {cancelModalOpen && requestToCancel && (
        <PanelModalBackdrop onClose={() => setCancelModalOpen(false)}>
          <div className="admin-modal" style={{ width: '90%', maxWidth: '440px', background: '#0a0e1a', border: '1px solid rgba(239, 68, 68, 0.4)', borderRadius: '16px', padding: '1.5rem', boxShadow: '0 20px 50px rgba(0,0,0,0.8)' }}>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '0.75rem' }}>
              <h3 style={{ margin: 0, color: '#ef4444', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.1rem', fontFamily: 'var(--font-heading)' }}>
                <i className="fa-solid fa-circle-exclamation"></i>
                {cancelModalMode === 'reject_credentials' ? 'Reject Account Request' : 'Cancel Game Request'}
              </h3>
              <button
                type="button"
                onClick={() => setCancelModalOpen(false)}
                style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: '1.1rem', cursor: 'pointer' }}
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <p style={{ margin: 0, color: '#cbd5e1', fontSize: '0.85rem', lineHeight: '1.5' }}>
                {cancelModalMode === 'reject_credentials' ? (
                  <>
                    Reject this request without saving credentials. The player will see your{' '}
                    <strong style={{ color: '#fbbf24' }}>reason</strong> on their game hub and in notifications.
                  </>
                ) : (
                  <>
                    Are you sure you want to <strong style={{ color: '#ef4444' }}>CANCEL</strong> this game account request?
                  </>
                )}
              </p>

              <div style={{ background: '#0f172a', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '10px', padding: '0.85rem', fontSize: '0.8rem', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <div>
                  <span style={{ color: '#94a3b8' }}>Player: </span>
                  <strong style={{ color: '#fff' }}>{requestToCancel.userName || '—'}</strong>
                </div>
                <div>
                  <span style={{ color: '#94a3b8' }}>Email: </span>
                  <span style={{ color: 'var(--cyan-primary, #00f0ff)', fontFamily: 'monospace', fontWeight: 600 }}>{requestToCancel.userEmail}</span>
                </div>
                <div>
                  <span style={{ color: '#94a3b8' }}>Requested Game: </span>
                  <span className="admin-badge-preview b-hot" style={{ marginLeft: '4px' }}>{requestToCancel.gameTitle}</span>
                </div>
              </div>

              <div className="input-group" style={{ marginBottom: '0.25rem' }}>
                <label htmlFor="cancel-reason" style={{ fontSize: '0.75rem', color: '#94a3b8', marginBottom: '0.35rem', display: 'block' }}>
                  {cancelModalMode === 'reject_credentials'
                    ? 'Rejection reason (shown to player) *'
                    : 'Cancellation Reason (Optional)'}
                </label>
                <div className="input-wrapper">
                  <i className="fa-solid fa-comment-dots input-icon"></i>
                  <input
                    type="text"
                    id="cancel-reason"
                    placeholder={
                      cancelModalMode === 'reject_credentials'
                        ? 'e.g. Game not available / Invalid signup details'
                        : 'e.g. Cancelled by admin / Invalid request'
                    }
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    style={{ fontSize: '0.8rem' }}
                    required={cancelModalMode === 'reject_credentials'}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setCancelModalOpen(false)}
                  className="action-row-btn"
                  style={{ flex: 1, padding: '0.65rem', background: '#334155', color: '#fff', fontSize: '0.8rem', fontWeight: 'bold', borderRadius: '8px', border: 'none', cursor: 'pointer' }}
                >
                  Close / Back
                </button>
                <button
                  type="button"
                  onClick={handleConfirmCancel}
                  disabled={isCancelling}
                  className="submit-btn"
                  style={{
                    flex: 1.2,
                    padding: '0.65rem',
                    background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)',
                    color: '#fff',
                    fontSize: '0.8rem',
                    fontWeight: 'bold',
                    borderRadius: '8px',
                    border: 'none',
                    cursor: isCancelling ? 'wait' : 'pointer',
                    opacity: isCancelling ? 0.7 : 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.4rem',
                    margin: 0
                  }}
                >
                  {isCancelling ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-xmark"></i>}
                  <span>
                    {isCancelling
                      ? cancelModalMode === 'reject_credentials'
                        ? 'Rejecting...'
                        : 'Cancelling...'
                      : cancelModalMode === 'reject_credentials'
                        ? 'Confirm Reject'
                        : 'Confirm Cancel'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </PanelModalBackdrop>
      )}
    </section>
  );
}
