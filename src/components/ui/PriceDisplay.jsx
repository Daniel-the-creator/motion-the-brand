import { formatPrice, getEffectiveProductPricing } from '../../utils/format';

/**
 * Displays active product pricing. When a time-boxed sale is active, shows
 * the original price with a strikethrough beside the current sale price.
 */
export default function PriceDisplay({
  product,
  nowMs,
  className = '',
  priceClassName = 'text-accent',
  salePriceClassName = 'font-semibold text-white',
  strikeClassName = 'text-muted line-through',
  stacked = false,
}) {
  const { onSale, effectivePrice, originalPrice } = getEffectiveProductPricing(product, nowMs);

  if (!onSale) {
    return <span className={`${priceClassName} ${className}`}>{formatPrice(effectivePrice)}</span>;
  }

  return (
    <span
      className={`inline-flex ${stacked ? 'flex-col items-end gap-0' : 'flex-wrap items-baseline gap-2'} ${className}`}
    >
      <span className={salePriceClassName}>{formatPrice(effectivePrice)}</span>
      <span className={`text-[0.82em] ${strikeClassName}`} aria-label={`Original price ${formatPrice(originalPrice)}`}>
        {formatPrice(originalPrice)}
      </span>
    </span>
  );
}
