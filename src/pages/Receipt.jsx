import { useCallback, useEffect, useRef, useState } from 'react';
import { usePageReturn } from '../utils/usePageReturn';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Lock,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { LOGO_SRC } from '../config/images';
import { SITE } from '../config/site';
import { useUI } from '../context/UIContext';
import { formatPrice } from '../utils/format';
import { generateReceiptPdf, getReceiptFilename } from '../utils/receiptPdf';
import {
  fetchOrderReceipt,
  getRecentReceiptRefs,
  retryOrderPayment,
  saveRecentReceiptRef,
  verifyOrderPayment,
} from '../services/api';
import SafeImage from '../components/ui/SafeImage';
import Button from '../components/ui/Button';
import { Spinner } from '../components/ui/States';

function formatDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-NG', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return String(iso);
  }
}

export default function Receipt() {
  const { orderNumber: paramOrder } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useUI();

  const tokenParam = (searchParams.get('token') || '').trim();
  const preloaded = location.state?.preloadedReceipt || null;
  const emailSent = Boolean(location.state?.emailSent);

  const [receipt, setReceipt] = useState(preloaded);
  const [activeToken, setActiveToken] = useState(tokenParam);
  const [loading, setLoading] = useState(!preloaded && Boolean(paramOrder && tokenParam));
  const [error, setError] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const redirectedRef = useRef(false);
  usePageReturn(
    useCallback(() => {
      if (redirectedRef.current) {
        redirectedRef.current = false;
        setRetrying(false);
      }
    }, []),
  );

  // Manual lookup state (Order Number + Email)
  const [lookupOrder, setLookupOrder] = useState(paramOrder || '');
  const [lookupEmail, setLookupEmail] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const recentRefs = getRecentReceiptRefs();

  const loadByToken = useCallback(async (ord, tok) => {
    if (!ord || !tok) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetchOrderReceipt({ orderNumber: ord, token: tok });
      setReceipt(res.receipt);
      setActiveToken(res.receipt_token || tok);
      saveRecentReceiptRef({
        orderNumber: res.receipt.order_number,
        token: res.receipt_token || tok,
        reference: res.receipt.payment_reference,
      });
    } catch (err) {
      setError(err.message || 'Unable to access receipt. Verify your order credentials.');
      setReceipt(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (preloaded && paramOrder === preloaded.order_number) {
      setReceipt(preloaded);
      setLoading(false);
      return;
    }
    if (paramOrder && tokenParam) {
      loadByToken(paramOrder, tokenParam);
    } else {
      setLoading(false);
    }
  }, [paramOrder, tokenParam, preloaded, loadByToken]);

  const handleLookupSubmit = async (e) => {
    e.preventDefault();
    const ord = lookupOrder.trim().toUpperCase();
    const em = lookupEmail.trim().toLowerCase();
    if (!ord || !em) {
      setError('Enter both your order number and checkout email address.');
      return;
    }
    setLookupBusy(true);
    setError('');
    try {
      const res = await fetchOrderReceipt({ orderNumber: ord, email: em });
      setReceipt(res.receipt);
      setActiveToken(res.receipt_token);
      saveRecentReceiptRef({
        orderNumber: res.receipt.order_number,
        token: res.receipt_token,
        reference: res.receipt.payment_reference,
      });
      navigate(`/receipt/${encodeURIComponent(res.receipt.order_number)}?token=${encodeURIComponent(res.receipt_token)}`, {
        replace: true,
        state: { preloadedReceipt: res.receipt },
      });
    } catch (err) {
      setError(err.message || 'No matching order found for that order number and email.');
    } finally {
      setLookupBusy(false);
    }
  };

  const handleReverify = async () => {
    if (!receipt?.payment_reference) return;
    setLoading(true);
    setError('');
    try {
      const res = await verifyOrderPayment({
        reference: receipt.payment_reference,
        token: activeToken,
      });
      if (res.receipt) {
        setReceipt(res.receipt);
      } else {
        await loadByToken(receipt.order_number, activeToken);
      }
      if (res.payment_status === 'paid') {
        toast('Payment confirmed!');
      } else {
        toast(res.message || `Status: ${res.payment_status}`, 'info');
      }
    } catch (err) {
      setError(err.message || 'Verification check failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRetryPayment = async () => {
    if (!receipt) return;
    setRetrying(true);
    try {
      const res = await retryOrderPayment({
        orderNumber: receipt.order_number,
        token: activeToken,
        email: lookupEmail || receipt.customer_email,
      });
      saveRecentReceiptRef({
        orderNumber: res.order_number,
        token: res.receipt_token,
        reference: res.reference,
      });
      redirectedRef.current = true;
      window.location.href = res.authorization_url;
    } catch (err) {
      toast(err.message || 'Could not retry payment', 'error');
      setRetrying(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!receipt || receipt.payment_status !== 'paid') return;
    setPdfBusy(true);
    try {
      await generateReceiptPdf(receipt);
      toast(`Downloaded ${getReceiptFilename(receipt.order_number)}`);
    } catch (err) {
      toast(err.message || 'Could not generate PDF receipt', 'error');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleCopyLink = async () => {
    if (!receipt || !activeToken) return;
    const shareUrl = `${window.location.origin}/receipt/${encodeURIComponent(receipt.order_number)}?token=${encodeURIComponent(activeToken)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast('Secure receipt link copied');
    } catch {
      setSearchParams({ token: activeToken });
      toast('Copy the URL from your address bar', 'info');
    }
  };

  if (loading) {
    return (
      <div className="pt-32">
        <Spinner label="Loading verified order receipt" />
      </div>
    );
  }

  // Secure Lookup Form if no verified receipt loaded yet
  if (!receipt) {
    return (
      <div className="container-x pb-20 pt-32 md:pt-40">
        <div className="mx-auto max-w-xl border border-line bg-surface p-7 md:p-10">
          <div className="flex items-center justify-between border-b border-line pb-5">
            <div>
              <p className="eyebrow flex items-center gap-1.5 text-white">
                <Lock className="h-3.5 w-3.5" /> Protected Order Access
              </p>
              <h1 className="display mt-1 text-4xl">Order Receipt</h1>
            </div>
            <img src={LOGO_SRC} alt={SITE.name} className="h-10 w-auto" />
          </div>

          <p className="mt-4 text-xs leading-relaxed text-muted">
            Enter your order number and the email address used at checkout to retrieve your verified receipt and download your A4 PDF.
          </p>

          <form onSubmit={handleLookupSubmit} className="mt-6 space-y-4">
            <div>
              <label className="mb-1.5 block text-[0.65rem] uppercase tracking-[0.22em] text-muted">
                Order Number
              </label>
              <input
                type="text"
                required
                placeholder="e.g. ORD-0001"
                value={lookupOrder}
                onChange={(e) => setLookupOrder(e.target.value.toUpperCase())}
                className="field uppercase"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-[0.65rem] uppercase tracking-[0.22em] text-muted">
                Checkout Email Address
              </label>
              <input
                type="email"
                required
                placeholder="you@example.com"
                value={lookupEmail}
                onChange={(e) => setLookupEmail(e.target.value)}
                className="field"
              />
            </div>

            {error && (
              <p className="flex items-center gap-2 border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300" role="alert">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {error}
              </p>
            )}

            <Button type="submit" disabled={lookupBusy} className="w-full">
              <Search className="h-4 w-4" />
              {lookupBusy ? 'Checking Order…' : 'View Verified Receipt'}
            </Button>
          </form>

          {recentRefs.length > 0 && (
            <div className="mt-8 border-t border-line pt-6">
              <p className="eyebrow mb-3">Recent Orders on This Device</p>
              <ul className="space-y-2">
                {recentRefs.map((refItem) => (
                  <li key={refItem.orderNumber}>
                    <Link
                      to={`/receipt/${encodeURIComponent(refItem.orderNumber)}?token=${encodeURIComponent(refItem.token)}`}
                      className="flex items-center justify-between border border-line bg-ink px-4 py-3 text-xs transition hover:border-white"
                    >
                      <span className="font-semibold tracking-wider text-white">{refItem.orderNumber}</span>
                      <span className="text-muted">View Receipt →</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    );
  }

  const isPaid = receipt.payment_status === 'paid';
  const isRefunded = receipt.payment_status === 'refunded';
  const auth = receipt.payment_authorization || {};
  const paymentMethodDisplay = receipt.payment_channel
    ? `${String(receipt.payment_channel).toUpperCase()}${auth.brand ? ` · ${String(auth.brand).toUpperCase()}${auth.last4 ? ` •••• ${auth.last4}` : ''}` : ''}`
    : 'Paystack';

  return (
    <div className="container-x pb-20 pt-28 md:pt-36">
      {/* Top Action Bar (hidden when printing) */}
      <div className="print:hidden mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link to="/shop" className="text-xs uppercase tracking-[0.2em] text-muted hover:text-white">
          ← Continue Shopping
        </Link>

        {isPaid ? (
          <div className="flex flex-wrap items-center gap-2.5">
            {activeToken && (
              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex min-h-11 items-center gap-2 border border-line bg-surface px-4 text-xs uppercase tracking-[0.18em] text-white transition hover:border-white"
              >
                <Copy className="h-3.5 w-3.5" /> Save Link
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-11 items-center gap-2 border border-line bg-surface px-4 text-xs uppercase tracking-[0.18em] text-white transition hover:border-white"
            >
              <Printer className="h-3.5 w-3.5" /> Print Receipt
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={pdfBusy}
              className="inline-flex min-h-11 items-center gap-2 bg-white px-5 text-xs font-semibold uppercase tracking-[0.2em] text-ink transition hover:bg-accent disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {pdfBusy ? 'Generating PDF…' : 'Download Receipt'}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleReverify}
              className="inline-flex min-h-11 items-center gap-2 border border-line bg-surface px-4 text-xs uppercase tracking-[0.18em] text-white hover:border-white"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Check Payment Status
            </button>
            {!isRefunded && (
              <button
                type="button"
                onClick={handleRetryPayment}
                disabled={retrying}
                className="inline-flex min-h-11 items-center gap-2 bg-white px-5 text-xs font-semibold uppercase tracking-[0.2em] text-ink hover:bg-accent disabled:opacity-50"
              >
                {retrying ? 'Redirecting…' : 'Complete Payment'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Unpaid / Unverified Notice — NEVER render "PAYMENT SUCCESSFUL" unless backend verified paid */}
      {!isPaid && (
        <div className="mx-auto mb-8 max-w-3xl border border-amber-500/40 bg-amber-500/10 p-6">
          <div className="flex items-start gap-3">
            {receipt.payment_status === 'pending' ? (
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            ) : (
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
            )}
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white">
                Payment Status: {String(receipt.payment_status).toUpperCase()}
              </p>
              <p className="text-xs leading-relaxed text-muted">
                This order has not been confirmed as paid by Paystack. Once your payment succeeds and is verified, your official downloadable receipt will appear here automatically.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Digital Purchase Receipt Card */}
      <article className="receipt-sheet mx-auto max-w-3xl border border-line bg-surface print:border-0 print:bg-white print:text-black">
        {/* Receipt Brand Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-line bg-ink px-6 py-6 md:px-10 md:py-8 print:border-neutral-300 print:bg-white">
          <div className="flex items-center gap-4">
            <img src={LOGO_SRC} alt={SITE.name} className="h-12 w-auto" />
            <div>
              <h1 className="display text-3xl tracking-tight md:text-4xl print:text-black">{SITE.name}</h1>
              <p className="text-[0.62rem] uppercase tracking-[0.28em] text-muted print:text-neutral-600">
                {SITE.tagline} · Digital Receipt
              </p>
            </div>
          </div>

          <div className="text-left sm:text-right">
            {isPaid ? (
              <span className="inline-flex items-center gap-1.5 bg-emerald-500 px-3 py-1.5 text-[0.65rem] font-bold uppercase tracking-[0.22em] text-ink">
                <CheckCircle2 className="h-3.5 w-3.5" /> Payment Successful
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 text-[0.65rem] font-bold uppercase tracking-[0.22em] text-amber-300 print:text-black">
                {String(receipt.payment_status).toUpperCase()}
              </span>
            )}
            <p className="mt-2 font-mono text-sm font-semibold text-white print:text-black">
              {receipt.order_number}
            </p>
          </div>
        </header>

        {emailSent && isPaid && (
          <div className="print:hidden border-b border-line bg-emerald-500/10 px-6 py-3 text-xs text-emerald-300 md:px-10">
            Order confirmation email sent to <strong>{receipt.customer_email}</strong>.
          </div>
        )}

        {/* Meta Strip */}
        <div className="grid gap-4 border-b border-line bg-ink/40 px-6 py-5 sm:grid-cols-3 md:px-10 print:border-neutral-300 print:bg-neutral-50">
          <div>
            <p className="text-[0.6rem] uppercase tracking-[0.22em] text-muted print:text-neutral-500">Payment Reference</p>
            <p className="mt-1 break-all font-mono text-xs text-white print:text-black">{receipt.payment_reference}</p>
          </div>
          <div>
            <p className="text-[0.6rem] uppercase tracking-[0.22em] text-muted print:text-neutral-500">Transaction Date</p>
            <p className="mt-1 text-xs text-white print:text-black">
              {formatDateTime(receipt.paid_at || receipt.created_at)}
            </p>
          </div>
          <div>
            <p className="text-[0.6rem] uppercase tracking-[0.22em] text-muted print:text-neutral-500">Payment Method</p>
            <p className="mt-1 text-xs text-white print:text-black">{paymentMethodDisplay}</p>
          </div>
        </div>

        {/* Customer & Delivery Grid */}
        <div className="grid gap-8 border-b border-line px-6 py-6 sm:grid-cols-2 md:px-10 print:border-neutral-300">
          <div>
            <p className="eyebrow mb-2 print:text-neutral-500">Customer Details</p>
            <p className="text-sm font-semibold text-white print:text-black">{receipt.customer_name}</p>
            <p className="mt-1 text-xs text-muted print:text-neutral-700">{receipt.customer_email}</p>
            <p className="mt-0.5 text-xs text-muted print:text-neutral-700">{receipt.customer_phone}</p>
          </div>

          <div>
            <p className="eyebrow mb-2 print:text-neutral-500">Delivery Address</p>
            <p className="text-sm font-semibold text-white print:text-black">
              {[receipt.delivery_neighbourhood, receipt.delivery_lga, receipt.delivery_city, receipt.delivery_state]
                .filter(Boolean)
                .join(', ')}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted print:text-neutral-700">
              {receipt.delivery_address}
              {receipt.delivery_country ? ` · ${receipt.delivery_country}` : ''}
            </p>
            {receipt.nearest_bus_stop && (
              <p className="mt-1 text-xs text-muted print:text-neutral-700">
                Nearest Bus Stop: <span className="text-white print:text-black">{receipt.nearest_bus_stop}</span>
              </p>
            )}
            {receipt.delivery_instructions && (
              <p className="mt-1 text-xs italic text-muted print:text-neutral-600">
                Note: {receipt.delivery_instructions}
              </p>
            )}
          </div>
        </div>

        {/* Purchased Items */}
        <div className="border-b border-line px-6 py-6 md:px-10 print:border-neutral-300">
          <div className="mb-4 flex items-center justify-between">
            <p className="eyebrow print:text-neutral-500">Purchased Pieces</p>
            <span className="text-[0.65rem] uppercase tracking-widest text-muted print:text-neutral-600">
              Fulfilment: {String(receipt.order_status || '').replace('_', ' ').toUpperCase()}
            </span>
          </div>

          <ul className="divide-y divide-line print:divide-neutral-200">
            {(receipt.items || []).map((item) => (
              <li key={item.id || `${item.product_id}-${item.selected_size}-${item.selected_colour}`} className="flex items-center gap-4 py-4">
                {item.product_image && (
                  <div className="h-16 w-14 shrink-0 overflow-hidden border border-line bg-white print:border-neutral-300">
                    <SafeImage
                      src={item.product_image}
                      alt={item.product_name}
                      label={item.product_name}
                      className="h-full w-full object-contain p-0.5"
                    />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium uppercase text-white print:text-black">{item.product_name}</p>
                  <p className="mt-0.5 text-xs text-muted print:text-neutral-600">
                    {[
                      item.selected_size ? `Size: ${item.selected_size}` : null,
                      item.selected_colour ? `Colour: ${item.selected_colour}` : null,
                      `Qty: ${item.quantity}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold text-white print:text-black">{formatPrice(item.total_price)}</p>
                  <p className="text-[0.7rem] text-muted print:text-neutral-600">
                    {formatPrice(item.unit_price)} each
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        {/* Totals Summary */}
        <div className="px-6 py-6 md:px-10">
          <div className="ml-auto max-w-xs space-y-2.5 text-sm">
            <div className="flex justify-between text-muted print:text-neutral-700">
              <span>Subtotal</span>
              <span className="text-white print:text-black">{formatPrice(receipt.subtotal)}</span>
            </div>
            <div className="flex justify-between text-muted print:text-neutral-700">
              <span>Delivery Fee</span>
              <span className="text-white print:text-black">
                {Number(receipt.delivery_fee) === 0 ? 'FREE' : formatPrice(receipt.delivery_fee)}
              </span>
            </div>
            {Number(receipt.discount) > 0 && (
              <div className="flex justify-between text-emerald-400 print:text-emerald-700">
                <span>Discount{receipt.discount_code ? ` (${receipt.discount_code})` : ''}</span>
                <span>−{formatPrice(receipt.discount)}</span>
              </div>
            )}
            <div className="flex items-baseline justify-between border-t border-line pt-3 print:border-neutral-400">
              <span className="eyebrow !text-white print:!text-black">
                {isPaid ? 'Total Amount Paid' : 'Order Total'}
              </span>
              <span className="display text-3xl text-white print:text-black">
                {formatPrice(receipt.total_amount)}
              </span>
            </div>
          </div>
        </div>

        {/* Receipt Footer */}
        <footer className="border-t border-line bg-ink/50 px-6 py-4 text-center text-[0.68rem] uppercase tracking-[0.2em] text-muted md:px-10 print:border-neutral-300 print:bg-white print:text-neutral-600">
          MOTION · Built to Move · {SITE.contact.address} · {SITE.contact.phone}
        </footer>
      </article>
    </div>
  );
}
