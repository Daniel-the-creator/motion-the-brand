import { useEffect, useMemo, useState } from 'react';
import { Clock, Flame } from 'lucide-react';
import Button from './Button';
import { DECEMBER_SALE_ENDS_AT, getCountdownParts, getEffectiveProductPricing } from '../../utils/format';

/**
 * Shared 1-second clock hook used by countdowns so timers auto-expire cleanly without leaks.
 */
export function useLiveNow(active = true, intervalMs = 1000) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [active, intervalMs]);

  return nowMs;
}

const pad2 = (n) => String(Math.max(0, n)).padStart(2, '0');

/**
 * Compact 4-cell live countdown timer box for individual product pages or modals.
 */
export function SaleCountdownBox({ endsAt, label = 'December Sale', className = '' }) {
  const nowMs = useLiveNow(Boolean(endsAt));
  const parts = useMemo(() => getCountdownParts(endsAt, nowMs), [endsAt, nowMs]);

  if (!parts) return null;

  const cells = [
    { unit: 'Days', value: pad2(parts.days) },
    { unit: 'Hrs', value: pad2(parts.hours) },
    { unit: 'Min', value: pad2(parts.minutes) },
    { unit: 'Sec', value: pad2(parts.seconds) },
  ];

  return (
    <div
      data-testid="sale-countdown"
      className={`border border-red-500/40 bg-red-950/20 p-3.5 sm:p-4 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[0.65rem] font-bold uppercase tracking-[0.22em] text-red-300">
          <Flame className="h-3.5 w-3.5 text-red-400" />
          {label} — Price Reverts After Dec 31
        </span>
        <span className="inline-flex items-center gap-1 text-[0.6rem] uppercase tracking-[0.18em] text-muted">
          <Clock className="h-3 w-3 text-red-300" /> Ends Dec 31 · 11:59 PM WAT
        </span>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-2 text-center">
        {cells.map((c) => (
          <div key={c.unit} className="border border-line/70 bg-ink/85 py-2">
            <p className="display text-xl text-white sm:text-2xl">{c.value}</p>
            <p className="text-[0.55rem] uppercase tracking-[0.2em] text-muted">{c.unit}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Storefront December Sale announcement & live countdown bar.
 * Automatically disappears when all sale items expire or past December 31.
 */
export default function SaleCountdownBanner({ products = [], variant = 'banner', className = '' }) {
  const activeSaleEnd = useMemo(() => {
    const activeDates = products
      .map((p) => getEffectiveProductPricing(p))
      .filter((pricing) => pricing.onSale && pricing.saleEndsAt)
      .map((pricing) => pricing.saleEndsAt);
    return activeDates[0] || DECEMBER_SALE_ENDS_AT;
  }, [products]);

  const saleCount = useMemo(
    () => products.filter((p) => getEffectiveProductPricing(p).onSale).length,
    [products],
  );

  const nowMs = useLiveNow(saleCount > 0);
  const parts = useMemo(() => getCountdownParts(activeSaleEnd, nowMs), [activeSaleEnd, nowMs]);

  if (saleCount === 0 || !parts) return null;

  if (variant === 'compact') {
    return (
      <div
        data-testid="hero-sale-countdown"
        className={`border border-red-500/40 bg-red-950/25 px-3.5 py-2.5 backdrop-blur-sm ${className}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 shrink-0 text-red-400" />
            <div>
              <p className="text-[0.64rem] font-bold uppercase tracking-[0.22em] text-white">
                December Sales · Branded Tees ₦12,000
              </p>
              <p className="text-[0.58rem] uppercase tracking-[0.16em] text-red-200/80">
                Original prices restore automatically on Jan 1
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 font-mono text-xs font-bold tracking-wider text-white">
            <span className="border border-line bg-ink px-2 py-1">{pad2(parts.days)}d</span>
            <span className="text-muted">:</span>
            <span className="border border-line bg-ink px-2 py-1">{pad2(parts.hours)}h</span>
            <span className="text-muted">:</span>
            <span className="border border-line bg-ink px-2 py-1">{pad2(parts.minutes)}m</span>
            <span className="text-muted">:</span>
            <span className="border border-line bg-ink px-2 py-1 text-red-300">{pad2(parts.seconds)}s</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <section
      data-testid="sale-countdown-banner"
      aria-label="December Sales Countdown"
      className={`border-y border-line bg-surface ${className}`}
    >
      <div className="container-x flex flex-col items-start justify-between gap-5 py-6 md:flex-row md:items-center md:py-7">
        <div className="space-y-1.5">
          <p className="inline-flex items-center gap-2 text-[0.65rem] font-bold uppercase tracking-[0.26em] text-red-300">
            <Flame className="h-3.5 w-3.5 text-red-400" />
            December Sales Event · {saleCount} Branded Tees Marked Down
          </p>
          <h2 className="display text-2xl text-white sm:text-3xl md:text-4xl">
            Branded Tees Now ₦12,000
          </h2>
          <p className="text-xs text-muted sm:text-sm">
            Prices automatically revert to their original retail value once December ends (Dec 31, 11:59 PM WAT).
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center justify-between gap-4 md:w-auto md:justify-end">
          <div className="grid grid-cols-4 gap-2 text-center">
            {[
              { label: 'Days', val: pad2(parts.days) },
              { label: 'Hrs', val: pad2(parts.hours) },
              { label: 'Min', val: pad2(parts.minutes) },
              { label: 'Sec', val: pad2(parts.seconds) },
            ].map((cell) => (
              <div key={cell.label} className="min-w-[3.2rem] border border-line bg-ink px-2.5 py-2">
                <p className="display text-xl text-white sm:text-2xl">{cell.val}</p>
                <p className="text-[0.52rem] uppercase tracking-[0.18em] text-muted">{cell.label}</p>
              </div>
            ))}
          </div>
          <Button to="/shop?category=t-shirts" variant="primary" className="shrink-0">
            Shop Tees
          </Button>
        </div>
      </div>
    </section>
  );
}
