import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Lock, MessageCircle, Minus, Plus, ShoppingBag, Trash2, Truck, X } from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useCatalog } from '../../context/CatalogContext';
import { useUI } from '../../context/UIContext';
import { FREE_SHIPPING_THRESHOLD } from '../../config/shipping';
import { formatPrice, getEffectiveProductPricing, resolveColorImage } from '../../utils/format';
import { checkoutViaWhatsApp } from '../../utils/whatsapp';
import SafeImage from '../ui/SafeImage';
import Button from '../ui/Button';
import PriceDisplay from '../ui/PriceDisplay';

export default function CartDrawer() {
  const { items, isOpen, closeCart, totalQuantity, removeItem, updateQuantity, updateVariant, clearCart } = useCart();
  const { products } = useCatalog();
  const { toast } = useUI();
  const navigate = useNavigate();

  useEffect(() => {
    document.body.style.overflow = isOpen ? 'hidden' : '';
    const onKey = (e) => e.key === 'Escape' && closeCart();
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = ''; window.removeEventListener('keydown', onKey); };
  }, [isOpen, closeCart]);

  const validateSelections = () => {
    const incomplete = items.find((i) => (i.sizes.length && !i.size) || (i.colors.length && !i.color));
    if (incomplete) {
      toast(`Select size & color for ${incomplete.name}`, 'error');
      return false;
    }
    return true;
  };

  const handleCheckout = () => {
    if (!validateSelections()) return;
    closeCart();
    navigate('/checkout');
  };

  const liveItems = items.map((item) => {
    const prod = products.find((p) => p.id === item.productId);
    const pricing = getEffectiveProductPricing(prod || item);
    return { ...item, livePrice: pricing.effectivePrice, pricingSource: prod || item };
  });

  const liveSubtotal = liveItems.reduce((s, i) => s + i.livePrice * i.quantity, 0);

  const handleWhatsAppCheckout = () => {
    if (!validateSelections()) return;
    checkoutViaWhatsApp(liveItems);
  };

  const shippingProgress = Math.min(100, Math.round((liveSubtotal / FREE_SHIPPING_THRESHOLD) * 100));
  const remainingForFreeShipping = Math.max(0, FREE_SHIPPING_THRESHOLD - liveSubtotal);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div key="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={closeCart}
            className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-[2px]" />
          <motion.aside key="drawer" role="dialog" aria-modal="true" aria-label="Shopping bag"
            initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }}
            transition={{ type: 'tween', duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-y-0 right-0 z-[70] flex w-full max-w-md flex-col border-l border-line bg-surface">
            <div className="flex items-center justify-between border-b border-line px-5 py-5">
              <div className="flex items-baseline gap-3">
                <h2 className="display text-2xl">Bag <span className="text-muted">({totalQuantity})</span></h2>
                {items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearCart();
                      toast('Bag cleared', 'info');
                    }}
                    className="text-[0.6rem] uppercase tracking-[0.2em] text-muted underline hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>
              <button type="button" onClick={closeCart} aria-label="Close bag" className="flex h-11 w-11 items-center justify-center hover:text-accent"><X className="h-5 w-5" /></button>
            </div>

            {items.length > 0 && (
              <div className="border-b border-line bg-ink/70 px-5 py-3">
                <div className="flex items-center justify-between gap-2 text-[0.65rem] uppercase tracking-[0.16em]">
                  <span className="flex items-center gap-1.5 text-accent">
                    <Truck className="h-3.5 w-3.5 text-white" />
                    {remainingForFreeShipping === 0
                      ? 'Free Nationwide Shipping Unlocked'
                      : `${formatPrice(remainingForFreeShipping)} away from free shipping`}
                  </span>
                  <span className="text-muted">{shippingProgress}%</span>
                </div>
                <div className="mt-2 h-1 w-full overflow-hidden bg-line">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${shippingProgress}%` }}
                    transition={{ duration: 0.4 }}
                    className={`h-full ${remainingForFreeShipping === 0 ? 'bg-emerald-400' : 'bg-white'}`}
                  />
                </div>
              </div>
            )}

            {items.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-5 px-6 text-center">
                <div className="flex h-16 w-16 items-center justify-center border border-line bg-ink">
                  <ShoppingBag className="h-7 w-7 text-muted" />
                </div>
                <div>
                  <p className="display text-2xl">Your bag is empty</p>
                  <p className="mt-2 text-sm text-muted">Explore Drop 001 and add pieces to your bag.</p>
                </div>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <Button to="/shop" variant="primary" onClick={closeCart}>Browse Shop</Button>
                  <Button to="/collections/drop-001" variant="outline" onClick={closeCart}>Drop 001</Button>
                </div>
              </div>
            ) : (
              <>
                <ul className="flex-1 divide-y divide-line overflow-y-auto px-5">
                  <AnimatePresence initial={false}>
                    {liveItems.map((item) => {
                      const prod = products.find((p) => p.id === item.productId);
                      const colorIdx = prod?.colors?.findIndex((c) => c.name === item.color) ?? -1;
                      const colorObj = colorIdx >= 0 ? prod.colors[colorIdx] : null;
                      const thumb = (prod && colorObj ? resolveColorImage(prod, colorObj, colorIdx) : null) || item.image;
                      return (
                        <motion.li
                          key={item.key}
                          layout
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, x: 24 }}
                          transition={{ duration: 0.2 }}
                          className="flex gap-4 py-5"
                        >
                          <Link to={`/product/${item.slug}`} onClick={closeCart} className="block h-28 w-22 shrink-0 overflow-hidden border border-line/60 bg-white" style={{ width: 88 }}>
                            <SafeImage src={thumb} alt={item.name} label={item.name} className="h-full w-full object-contain p-1" />
                          </Link>
                          <div className="flex min-w-0 flex-1 flex-col">
                            <div className="flex justify-between gap-2">
                              <Link to={`/product/${item.slug}`} onClick={closeCart} className="text-sm font-medium uppercase leading-tight hover:text-accent">{item.name}</Link>
                              <button type="button" onClick={() => removeItem(item.key)} aria-label={`Remove ${item.name}`} className="-mr-2 -mt-2 flex h-10 w-10 shrink-0 items-center justify-center text-muted hover:text-red-400"><Trash2 className="h-4 w-4" /></button>
                            </div>
                            <p className="mt-1 text-sm text-accent"><PriceDisplay product={item.pricingSource} /></p>

                            <div className="mt-2 flex flex-wrap gap-2">
                              {item.sizes.length > 0 && (
                                <select aria-label="Size" value={item.size || ''} onChange={(e) => updateVariant(item.key, { size: e.target.value })} className="field !w-auto !px-2 !py-1.5 !text-xs">
                                  {!item.size && <option value="">Size</option>}
                                  {item.sizes.map((s) => <option key={s} value={s}>{s}</option>)}
                                </select>
                              )}
                              {item.colors.length > 0 && (
                                <select aria-label="Color" value={item.color || ''} onChange={(e) => updateVariant(item.key, { color: e.target.value })} className="field !w-auto !px-2 !py-1.5 !text-xs">
                                  {!item.color && <option value="">Color</option>}
                                  {item.colors.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                                </select>
                              )}
                            </div>

                            <div className="mt-auto flex items-center justify-between pt-3">
                              <div className="flex items-center border border-line">
                                <button type="button" aria-label="Decrease quantity" onClick={() => updateQuantity(item.key, item.quantity - 1)} className="flex h-10 w-10 items-center justify-center hover:bg-card"><Minus className="h-3.5 w-3.5" /></button>
                                <span className="w-8 text-center text-sm" aria-live="polite">{item.quantity}</span>
                                <button type="button" aria-label="Increase quantity" disabled={item.quantity >= item.maxStock} onClick={() => updateQuantity(item.key, item.quantity + 1)} className="flex h-10 w-10 items-center justify-center hover:bg-card disabled:opacity-30"><Plus className="h-3.5 w-3.5" /></button>
                              </div>
                              <p className="text-sm font-medium">{formatPrice(item.livePrice * item.quantity)}</p>
                            </div>
                          </div>
                        </motion.li>
                      );
                    })}
                  </AnimatePresence>
                </ul>

                <div className="space-y-3 border-t border-line bg-ink px-5 py-5">
                  <div className="flex items-baseline justify-between">
                    <span className="eyebrow">Subtotal ({totalQuantity} {totalQuantity === 1 ? 'item' : 'items'})</span>
                    <span className="display text-2xl">{formatPrice(liveSubtotal)}</span>
                  </div>
                  <p className="text-xs text-muted">Delivery calculated at checkout. Pay securely via Paystack for instant digital receipt.</p>
                  <Button variant="primary" onClick={handleCheckout} className="w-full">
                    <Lock className="h-3.5 w-3.5" /> Proceed to Checkout
                  </Button>
                  <button
                    type="button"
                    onClick={handleWhatsAppCheckout}
                    className="flex w-full items-center justify-center gap-1.5 py-1.5 text-[0.65rem] uppercase tracking-[0.2em] text-muted transition hover:text-white"
                  >
                    <MessageCircle className="h-3.5 w-3.5" /> Or order via WhatsApp Concierge
                  </button>
                </div>
              </>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
