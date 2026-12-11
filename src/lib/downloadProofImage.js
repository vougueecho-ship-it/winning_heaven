/**
 * Download payment screenshot (base64 / data URL / http) as a file in the browser.
 */

import { resolveProtectedMediaUrl } from './staffSessionClient';
import { secureFetch } from './secureFetcher';

function safeFilename(filename) {
  return (filename || 'payment-proof.jpg').replace(/[^\w.\-@]+/g, '_').slice(0, 120) || 'payment-proof.jpg';
}

function triggerBlobDownload(blob, filename) {
  const ext =
    blob.type?.includes('png') ? 'png' : blob.type?.includes('webp') ? 'webp' : blob.type?.includes('jpeg') ? 'jpg' : 'jpg';
  let name = safeFilename(filename);
  if (!/\.\w{2,5}$/.test(name)) name = `${name}.${ext}`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 250);
}

function normalizeImageSrc(src) {
  const trimmed = String(src || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:') || trimmed.startsWith('http') || trimmed.startsWith('/')) {
    return trimmed;
  }
  if (trimmed.length > 80 && /^[A-Za-z0-9+/=\s]+$/.test(trimmed.replace(/\s/g, ''))) {
    const bare = trimmed.replace(/\s/g, '');
    const mime = bare.startsWith('/9j/') ? 'image/jpeg' : bare.startsWith('iVBOR') ? 'image/png' : 'image/jpeg';
    return `data:${mime};base64,${bare}`;
  }
  return trimmed;
}

function blobViaCanvas(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('canvas'));
          return;
        }
        ctx.drawImage(img, 0, 0);
        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob);
            else reject(new Error('toBlob'));
          },
          'image/jpeg',
          0.92
        );
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = () => reject(new Error('image load'));
    img.src = dataUrl;
  });
}

export async function downloadProofImage(src, filename = 'payment-proof.jpg') {
  const normalized = normalizeImageSrc(resolveProtectedMediaUrl(normalizeImageSrc(src) || src));
  if (!normalized) return false;

  try {
    if (normalized.startsWith('data:')) {
      try {
        const res = await fetch(normalized);
        const blob = await res.blob();
        if (blob.size > 0) {
          triggerBlobDownload(blob, filename);
          return true;
        }
      } catch {
        /* fall through to canvas */
      }
      const blob = await blobViaCanvas(normalized);
      triggerBlobDownload(blob, filename);
      return true;
    }

    const res = await secureFetch(normalized);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    triggerBlobDownload(blob, filename);
    return true;
  } catch {
    try {
      const blob = await blobViaCanvas(normalized.startsWith('data:') ? normalized : normalizeImageSrc(src));
      triggerBlobDownload(blob, filename);
      return true;
    } catch {
      return false;
    }
  }
}

export function proofDownloadFilename(tx = {}, field = 'screenshot') {
  const id = tx.id || tx.transactionId || 'proof';
  const email = (tx.userEmail || 'player').split('@')[0];
  const type = (tx.type || 'payment').toLowerCase();
  return `${type}-${id}-${email}-${field}.jpg`;
}