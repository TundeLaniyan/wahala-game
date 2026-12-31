/**
 * The player-card banners (Career Stage B). Original WAHALA! artwork drawn as inline SVG (no image files, no brand marks, no
 * external font): each banner is keyed by the id the platform stores. A banner is COSMETIC: nothing here is read by the simulation,
 * and the match server never sees which banner a player has. Presentational.
 */
import { useId } from 'react';
import type { ReactElement } from 'react';

/** The ids the platform can grant (player-platform/src/career/banners.ts). An unknown id draws the plain card. */
export const BANNER_IDS = ['banner_danfo_stripe', 'banner_eko_nights'] as const;
export type KnownBannerId = (typeof BANNER_IDS)[number];

const W = 340;
const H = 96;

/** Yellow danfo bus livery: black diagonal stripes over a bus-yellow field, a bonnet line and a plate. */
function DanfoStripe({ uid }: { uid: string }): ReactElement {
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-y`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd23a" />
          <stop offset="1" stopColor="#f5a623" />
        </linearGradient>
        <pattern
          id={`${uid}-s`}
          width="26"
          height="26"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-24)"
        >
          <rect width="13" height="26" fill="#14110a" opacity="0.88" />
        </pattern>
      </defs>
      <rect width={W} height={H} fill={`url(#${uid}-y)`} />
      <rect y="34" width={W} height="30" fill={`url(#${uid}-s)`} />
      <rect y="30" width={W} height="4" fill="#14110a" />
      <rect y="64" width={W} height="4" fill="#14110a" />
      <rect x="0" y="74" width={W} height="22" fill="#14110a" opacity="0.9" />
      {[28, 70, 112, 154, 196, 238, 280].map((x) => (
        <circle key={x} cx={x} cy="85" r="3.2" fill="#ffd23a" opacity="0.95" />
      ))}
      <rect x="236" y="8" width="94" height="16" rx="2" fill="#14110a" />
      <rect x="239" y="10" width="88" height="12" rx="1" fill="#ffd23a" />
      <text
        x="283"
        y="20"
        fontSize="10"
        fontWeight="700"
        textAnchor="middle"
        fill="#14110a"
        fontFamily="Impact, 'Bebas Neue', sans-serif"
        letterSpacing="2"
      >
        WAHALA!
      </text>
    </>
  );
}

/** Lagos after dark: violet sky into an ember horizon, a skyline with lit windows, lamp posts and a long low bridge. */
function EkoNights({ uid }: { uid: string }): ReactElement {
  const towers: [number, number, number][] = [
    [10, 40, 22],
    [34, 28, 18],
    [54, 46, 26],
    [82, 34, 20],
    [104, 22, 16],
    [122, 44, 24],
    [148, 30, 22],
    [172, 18, 18],
    [192, 40, 26],
    [220, 32, 20],
    [242, 24, 18],
    [262, 44, 24],
    [288, 34, 22],
    [312, 42, 26],
  ];
  const lamps = [44, 118, 204, 276];
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#140a35" />
          <stop offset="0.55" stopColor="#5a2a86" />
          <stop offset="1" stopColor="#ff7a3d" />
        </linearGradient>
        <radialGradient id={`${uid}-glow`}>
          <stop offset="0" stopColor="#ffe9a8" stopOpacity="0.95" />
          <stop offset="1" stopColor="#ffb800" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#${uid}-sky)`} />
      {[20, 66, 130, 188, 250, 316].map((x, i) => (
        <circle key={x} cx={x} cy={8 + ((i * 7) % 16)} r="1" fill="#fff" opacity="0.7" />
      ))}
      {towers.map(([x, h, w]) => (
        <g key={x}>
          <rect x={x} y={H - 22 - h} width={w} height={h + 22} fill="#0d0820" />
          {Array.from({ length: Math.floor(h / 9) }, (_, r) => (
            <rect
              key={r}
              x={x + 4 + ((r * 5 + x) % 6)}
              y={H - 22 - h + 5 + r * 9}
              width="3"
              height="4"
              fill="#ffd77a"
              opacity={(r + x) % 3 === 0 ? 0.25 : 0.9}
            />
          ))}
        </g>
      ))}
      <rect y={H - 22} width={W} height="22" fill="#0a0618" />
      <path d={`M0 ${H - 14} H${W}`} stroke="#ff7a3d" strokeWidth="1.5" opacity="0.7" />
      {lamps.map((x) => (
        <g key={x}>
          <circle cx={x} cy={H - 30} r="16" fill={`url(#${uid}-glow)`} />
          <rect x={x - 1} y={H - 36} width="2" height="22" fill="#0a0618" />
          <circle cx={x} cy={H - 36} r="2.4" fill="#fff3c4" />
        </g>
      ))}
    </>
  );
}

function Plain(): ReactElement {
  return (
    <>
      <rect width={W} height={H} fill="#141923" />
      <rect x="1" y="1" width={W - 2} height={H - 2} fill="none" stroke="#2e384d" strokeWidth="2" />
      <path d={`M0 ${H - 18} L${W} ${H - 40}`} stroke="#ffb800" strokeWidth="2" opacity="0.5" />
    </>
  );
}

export function BannerArt({ id, className }: { id: string | null; className?: string }): ReactElement {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <svg
      className={className}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      data-banner={id ?? 'none'}
    >
      {id === 'banner_danfo_stripe' ? (
        <DanfoStripe uid={uid} />
      ) : id === 'banner_eko_nights' ? (
        <EkoNights uid={uid} />
      ) : (
        <Plain />
      )}
    </svg>
  );
}

export interface PlayerCardProps {
  name: string;
  level: number;
  bannerId: string | null;
  /** A small line under the name ("Career Level 3", "Guest"). */
  caption?: string;
  testId?: string;
}

/** The player card: banner art behind the nickname and the career level. Names are React text. */
export function PlayerCard(p: PlayerCardProps): ReactElement {
  return (
    <div className="cr-card" data-testid={p.testId ?? 'cr-player-card'} data-banner={p.bannerId ?? 'none'}>
      <BannerArt id={p.bannerId} className="cr-card-art" />
      <div className="cr-card-text">
        <b className="cr-card-name">{p.name}</b>
        {p.caption && <small className="cr-card-caption">{p.caption}</small>}
      </div>
      <span className="cr-card-level" aria-label={`Career level ${p.level}`}>
        <small>LV</small>
        <b>{p.level}</b>
      </span>
    </div>
  );
}
