import clsx from 'clsx';
import { isHolidaySeason } from '../lib/season';

/** The official logo artwork (1536×1024). The mark is shown by cropping this exact file, never redrawn. */
export const LOGO_SRC = '/brand/MagiDocLogo.webp';
/** Square crop around the mark inside the artwork, in source pixels (the M spans x 454–1090, y 298–722). */
const CROP = { x: 392, y: 130, size: 760, width: 1536 };

/**
 * The MagiDoc mark: the official logo file on a deep-navy tile. During the holiday season it wears a small Santa
 * hat (festive=false keeps it plain, e.g. for printed reports and public docs).
 */
export function LogoMark({ size = 32, className, festive = true }: { size?: number; className?: string; festive?: boolean }) {
  const hat = festive && isHolidaySeason();
  return (
    <span
      className={clsx('relative inline-block shrink-0 align-middle', className)}
      style={{ width: size, height: size }}
      aria-hidden="true"
      data-logo
      data-festive={hat || undefined}
    >
      <span className="absolute inset-0 overflow-hidden rounded-[22%] bg-[#050B2A]">
        <img
          src={LOGO_SRC}
          alt=""
          draggable={false}
          decoding="async"
          className="absolute max-w-none select-none"
          style={{
            width: `${(CROP.width / CROP.size) * 100}%`,
            left: `${(-CROP.x / CROP.size) * 100}%`,
            top: `${(-CROP.y / CROP.size) * 100}%`,
          }}
        />
      </span>
      {hat && (
        // Santa hat on the M's left leg, its tip flopping over to the right.
        <svg viewBox="0 0 64 64" className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden="true">
          <g transform="translate(0.5 0) rotate(-14 11 13) scale(0.62) translate(4 6)">
            <path d="M5 16 C 9 3, 22 -7, 38 -3 C 42 -2, 43 3, 40 6 C 37 3, 33 3, 31 7 L 33 16 Z" fill="#E11D48" />
            <path d="M9 9 C 15 1, 24 -4, 35 -2" stroke="#BE123C" strokeWidth="1.5" strokeLinecap="round" fill="none" opacity=".6" />
            <rect x="2" y="13" width="34" height="8" rx="4" fill="#fff" />
            <circle cx="41" cy="7" r="4.5" fill="#fff" />
          </g>
        </svg>
      )}
    </span>
  );
}

export function Logo({ size = 30, className, showText = true, festive = true }: { size?: number; className?: string; showText?: boolean; festive?: boolean }) {
  return (
    <span className={clsx('inline-flex items-center gap-2.5 select-none', className)}>
      <LogoMark size={size} festive={festive} />
      {showText && (
        <span className="font-extrabold tracking-tight" style={{ fontSize: size * 0.62 }}>
          <span className="text-fg">Magi</span>
          <span className="brand-text">Doc</span>
        </span>
      )}
    </span>
  );
}
