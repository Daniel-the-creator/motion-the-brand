import { useCallback, useEffect, useRef, useState } from 'react';
import { usePageReturn } from '../utils/usePageReturn';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Clock, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useCatalog } from '../context/CatalogContext';
import { useUI } from '../context/UIContext';
import { LOGO_SRC } from '../config/images';
import { retryOrderPayment, saveRecentReceiptRef, verifyOrderPayment } from '../services/api';
import Button from '../components/ui/Button';

export default function PaymentCallback() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { clearCart } = useCart();
  const { refresh } = useCatalog();
  const { toast } = useUI();

  const reference = (params.get('reference') || params.get('trxref') || '').trim();
  const orderNumber = (params.get('order') || '').trim();
  const token = (params.get('token') || '').trim();

  const [state, setState] = useState({
    loading: true,
    verified: false,
    paymentStatus: 'pending',
    orderNumber: orderNumber || '',
    message: 'Verifying your transaction with Paystack…',
    error: '',
    canRetry: false,
  });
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

  const runVerification = useCallback(async () => {
    if (!reference) {
      setState({
        loading: false,
        verified: false,
        paymentStatus: 'failed',
        orderNumber: orderNumber || '',
        message: 'No payment reference found in the callback URL.',
        error: 'Missing payment reference.',
        canRetry: Boolean(orderNumber && token),
      });
      return;
    }

    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const res = await verifyOrderPayment({ reference, token });
      if (res.verified && res.payment_status === 'paid') {
        clearCart();
        refresh();
        if (res.order_number && token) {
          saveRecentReceiptRef({ orderNumber: res.order_number, token, reference });
        }
        toast('Payment verified! Loading your receipt.');
        navigate(
          `/receipt/${encodeURIComponent(res.order_number)}${token ? `?token=${encodeURIComponent(token)}` : ''}`,
          {
            replace: true,
            state: {
              preloadedReceipt: res.receipt || null,
              emailSent: Boolean(res.email_sent),
              freshVerified: true,
            },
          },
        );
        return;
      }

      setState({
        loading: false,
        verified: false,
        paymentStatus: res.payment_status || 'pending',
        orderNumber: res.order_number || orderNumber,
        message: res.message || 'Transaction has not been confirmed yet.',
        error: '',
        canRetry: Boolean(res.can_retry && (token || res.order_number)),
      });
    } catch (err) {
      setState((s) => ({
        ...s,
        loading: false,
        verified: false,
        error: err.message || 'Could not verify transaction right now.',
        canRetry: Boolean(orderNumber && token),
      }));
    }
  }, [reference, token, orderNumber, clearCart, refresh, navigate, toast]);

  useEffect(() => {
    runVerification();
  }, [runVerification]);

  const handleRetry = async () => {
    const targetOrder = state.orderNumber || orderNumber;
    if (!targetOrder || !token) {
      navigate('/checkout');
      return;
    }
    setRetrying(true);
    try {
      const res = await retryOrderPayment({ orderNumber: targetOrder, token });
      saveRecentReceiptRef({ orderNumber: res.order_number, token: res.receipt_token, reference: res.reference });
      redirectedRef.current = true;
      window.location.href = res.authorization_url;
    } catch (err) {
      toast(err.message || 'Could not restart payment', 'error');
      setRetrying(false);
    }
  };

  const isAbandoned = state.paymentStatus === 'abandoned';
  const isPending = state.paymentStatus === 'pending' && !state.error;

  return (
    <div className="container-x flex min-h-[82vh] items-center justify-center pb-20 pt-28 md:pt-36">
      <div className="w-full max-w-lg border border-line bg-surface p-8 text-center md:p-10">
        <img src={LOGO_SRC} alt="MOTION" className="mx-auto mb-6 h-10 w-auto" />

        {state.loading ? (
          <div className="space-y-4 py-6">
            <Loader2 className="mx-auto h-10 w-10 animate-spin text-white" />
            <h1 className="display text-3xl">Verifying Payment</h1>
            <p className="text-sm text-muted">
              Confirming your transaction securely with Paystack. Please do not close this tab…
            </p>
            {reference && (
              <p className="font-mono text-xs text-muted">Ref: {reference}</p>
            )}
          </div>
        ) : state.verified ? (
          <div className="space-y-4 py-4">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
            <h1 className="display text-3xl">Payment Verified</h1>
            <p className="text-sm text-muted">Redirecting to your digital receipt…</p>
          </div>
        ) : (
          <div className="space-y-5">
            {isPending ? (
              <Clock className="mx-auto h-10 w-10 text-amber-400" />
            ) : isAbandoned ? (
              <AlertTriangle className="mx-auto h-10 w-10 text-amber-400" />
            ) : (
              <ShieldAlert className="mx-auto h-10 w-10 text-red-400" />
            )}

            <div>
              <p className="eyebrow">
                Status: {String(state.paymentStatus || 'unverified').toUpperCase()}
              </p>
              <h1 className="display mt-2 text-3xl md:text-4xl">
                {isPending
                  ? 'Payment Pending'
                  : isAbandoned
                    ? 'Payment Not Completed'
                    : 'Payment Unsuccessful'}
              </h1>
            </div>

            <p className="text-sm leading-relaxed text-muted">
              {state.error || state.message}
            </p>

            {(state.orderNumber || reference) && (
              <div className="border border-line bg-ink/70 p-4 text-left text-xs">
                {state.orderNumber && (
                  <p className="flex justify-between py-1">
                    <span className="text-muted">Order Number</span>
                    <span className="font-semibold text-white">{state.orderNumber}</span>
                  </p>
                )}
                {reference && (
                  <p className="flex justify-between py-1">
                    <span className="text-muted">Payment Reference</span>
                    <span className="font-mono text-white">{reference}</span>
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-col gap-3 pt-2">
              {state.canRetry && token && (
                <Button onClick={handleRetry} disabled={retrying} className="w-full">
                  {retrying ? 'Redirecting to Paystack…' : 'Retry Payment Now'}
                </Button>
              )}
              {reference && (
                <Button variant="outline" onClick={runVerification} className="w-full">
                  <RefreshCw className="h-4 w-4" /> Re-check Payment Status
                </Button>
              )}
              <div className="flex justify-center gap-6 pt-2 text-xs uppercase tracking-[0.2em] text-muted">
                <Link to="/checkout" className="hover:text-white">
                  Back to Checkout
                </Link>
                <Link to="/shop" className="hover:text-white">
                  Continue Shopping
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
