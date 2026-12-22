import React from 'react';
import { countryDisplayName, flagCdnUrl } from '../../lib/countryDisplay';

export default function PlayerCountryFlag({ code, size = 18, title = '' }) {
  const country = String(code || '')
    .trim()
    .toUpperCase();
  const src = flagCdnUrl(country, size);
  if (!src) {
    return (
      <span
        title="Country not detected yet"
        style={{
          width: size,
          height: Math.max(12, Math.round(size * 0.75)),
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          opacity: 0.4
        }}
        aria-hidden
      >
        <i className="fa-solid fa-earth-americas" style={{ fontSize: Math.round(size * 0.72) }} />
      </span>
    );
  }
  const label = title || countryDisplayName(country) || country;

  return (
    <img
      src={src}
      alt=""
      title={label}
      width={size}
      height={Math.max(12, Math.round(size * 0.75))}
      style={{
        borderRadius: 3,
        objectFit: 'cover',
        flexShrink: 0,
        display: 'inline-block',
        verticalAlign: 'middle',
        boxShadow: '0 0 0 1px rgba(255,255,255,0.12)'
      }}
      loading="lazy"
      decoding="async"
    />
  );
}