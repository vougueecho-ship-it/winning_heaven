'use client';

import { useMemo } from 'react';

export default function ChristmasSnowfall({ active = true }) {
  const flakes = useMemo(() => {
    return Array.from({ length: 18 }, (_, i) => ({
      id: i,
      left: `${(i * 17 + 3) % 100}%`,
      delay: `${(i % 8) * 0.7}s`,
      duration: `${6 + (i % 5) * 1.8}s`,
      size: 0.55 + (i % 4) * 0.15
    }));
  }, []);

  if (!active) return null;

  return (
    <div className="christmas-snow-layer" aria-hidden>
      {flakes.map((f) => (
        <span
          key={f.id}
          className="christmas-snowflake"
          style={{
            left: f.left,
            animationDelay: f.delay,
            animationDuration: f.duration,
            fontSize: `${f.size}rem`
          }}
        >
          ❄
        </span>
      ))}
    </div>
  );
}