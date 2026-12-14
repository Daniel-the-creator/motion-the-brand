import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  MessageCircle,
  Package,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import {
  fetchAdminOrdersState,
  resendOrderWhatsAppAlert,
  signOut,
  testAdminWhatsAppAlert,
  updateAdminOrderStatus,
} from '../../services/api';
import { useUI } from '../../context/UIContext';
import { formatPrice } from '../../utils/format';
import { generateReceiptPdf } from '../../utils/receiptPdf';
import { Spinner } from '../ui/States';
import SafeImage from '../ui/SafeImage';

const PAYMENT_FILTERS = ['all', 'paid', 'pending', 'failed', 'abandoned', 'refunded'];
const ORDER_STATUSES = [
  'pending_payment',
  'processing',
  'packed',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
];

function paymentBadgeCls(status) {
  switch (status) {
    case 'paid':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'pending':
      return 'border-amber-500/40 bg-amber-500/15 text-amber-300';
    case 'refunded':
      return 'border-sky-500/40 bg-sky-500/15 text-sky-300';
    case 'failed':
    case 'abandoned':
    default:
      return 'border-red-500/40 bg-red-500/15 text-red-300';
  }
}

function orderBadgeCls(status) {
  switch (status) {
    case 'delivered':
      return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300';
    case 'shipped':
    case 'packed':
      return 'border-white/40 bg-white/10 text-white';
    case 'processing':
      return 'border-amber-400/40 bg-amber-400/10 text-amber-200';
    case 'cancelled':
    case 'refunded':
      return 'border-red-500/30 bg-red-500/10 text-red-300';
    default:
      return 'border-line bg-ink text-muted';
  }
}

function formatDate(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-NG', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return String(iso);
  }
}

export default function OrdersTab() {
  const { toast } = useUI();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [orderFilter, setOrderFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [updatingId, setUpdatingId] = useState(null);
  const [whatsappStatus, setWhatsappStatus] = useState(null);
  const [testingWa, setTestingWa] = useState(false);
  const [resendingWa, setResendingWa] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchAdminOrdersState({
        paymentStatus: paymentFilter,
        orderStatus: orderFilter,
        search,
      });
      setOrders(data.orders || []);
      if (data.whatsappAlertStatus) {
        setWhatsappStatus(data.whatsappAlertStatus);
      }
    } catch (err) {
      setError(err.message || 'Could not load orders.');
    } finally {
      setLoading(false);
    }
  }, [paymentFilter, orderFilter, search]);

  const handleTestWhatsApp = async () => {
    setTestingWa(true);
    try {
      const res = await testAdminWhatsAppAlert();
      if (res.whatsappAlertStatus) setWhatsappStatus(res.whatsappAlertStatus);
      if (res.ok) {
        toast(`Test WhatsApp alert sent via ${res.channel}`);
      } else {
        toast(res.error || 'WhatsApp alert not configured yet', 'error');
      }
    } catch (err) {
      toast(err.message || 'Failed to send test alert', 'error');
    } finally {
      setTestingWa(false);
    }
  };

  const handleResendOrderWhatsApp = async (orderId) => {
    setResendingWa(true);
    try {
      const res = await resendOrderWhatsAppAlert(orderId);
      if (res.order) {
        setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
        setSelectedOrder(res.order);
      }
      if (res.ok) {
        toast(`WhatsApp alert sent via ${res.channel}`);
      } else {
        toast(res.error || 'Could not send WhatsApp alert', 'error');
      }
    } catch (err) {
      toast(err.message || 'Failed to send WhatsApp alert', 'error');
    } finally {
      setResendingWa(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(load, 150);
    return () => clearTimeout(timer);
  }, [load]);

  const stats = useMemo(() => {
    const paidOrders = orders.filter((o) => o.payment_status === 'paid');
    const revenue = paidOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const pendingCount = orders.filter((o) => o.payment_status === 'pending').length;
    const issueCount = orders.filter((o) => ['failed', 'abandoned', 'refunded'].includes(o.payment_status)).length;
    return {
      total: orders.length,
      paidCount: paidOrders.length,
      pendingCount,
      issueCount,
      revenue,
    };
  }, [orders]);

  const handleStatusChange = async (order, nextStatus) => {
    setUpdatingId(order.id);
    try {
      const updated = await updateAdminOrderStatus(order.id, nextStatus);
      setOrders((prev) => prev.map((o) => (o.id === order.id ? updated : o)));
      if (selectedOrder?.id === order.id) setSelectedOrder(updated);
      toast(`${order.order_number} marked ${nextStatus.replace('_', ' ')}`);
    } catch (err) {
      toast(err.message || 'Could not update status', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Metrics Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="border border-line bg-surface p-4">
          <p className="eyebrow">Verified Revenue</p>
          <p className="display mt-2 text-2xl md:text-3xl">{formatPrice(stats.revenue)}</p>
        </div>
        <div className="border border-line bg-surface p-4">
          <p className="eyebrow flex items-center gap-1.5 text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" /> Paid Orders
          </p>
          <p className="display mt-2 text-2xl md:text-3xl">{stats.paidCount}</p>
        </div>
        <div className="border border-line bg-surface p-4">
          <p className="eyebrow flex items-center gap-1.5 text-amber-300">
            <Clock className="h-3.5 w-3.5" /> Pending
          </p>
          <p className="display mt-2 text-2xl md:text-3xl">{stats.pendingCount}</p>
        </div>
        <div className="border border-line bg-surface p-4">
          <p className="eyebrow flex items-center gap-1.5 text-red-300">
            <XCircle className="h-3.5 w-3.5" /> Failed / Refunded
          </p>
          <p className="display mt-2 text-2xl md:text-3xl">{stats.issueCount}</p>
        </div>
      </div>

      {/* WhatsApp Order Alerts Status */}
      {whatsappStatus && (
        <div
          className={`flex flex-col gap-3 border p-4 text-xs sm:flex-row sm:items-center sm:justify-between ${
            whatsappStatus.configured
              ? 'border-emerald-500/35 bg-emerald-500/10'
              : 'border-amber-500/35 bg-amber-500/10'
          }`}
        >
          <div className="space-y-1">
            <p className="flex items-center gap-2 font-semibold uppercase tracking-wider text-white">
              <Bell className={`h-3.5 w-3.5 ${whatsappStatus.configured ? 'text-emerald-400' : 'text-amber-400'}`} />
              Automated WhatsApp Order Alerts — {whatsappStatus.configured ? `Active (${whatsappStatus.provider})` : 'Setup Needed'}
            </p>
            {whatsappStatus.configured ? (
              <p className="text-muted">
                Instant WhatsApp notifications send to <span className="font-mono text-white">+{whatsappStatus.targetNumber}</span> whenever a customer order is paid.
              </p>
            ) : (
              <p className="text-amber-100/90 leading-relaxed">
                Recommended (free & instant): create a free Developer instance at <span className="font-mono text-white">green-api.com</span>, link WhatsApp by QR scan, and set <span className="font-mono text-white">GREEN_API_INSTANCE_ID</span> &amp; <span className="font-mono text-white">GREEN_API_TOKEN</span> in Supabase Secrets (or set <span className="font-mono text-white">CALLMEBOT_API_KEY</span> / <span className="font-mono text-white">TEXTMEBOT_API_KEY</span> / <span className="font-mono text-white">TERMII_API_KEY</span>). Alerts go to <span className="font-mono text-white">+{whatsappStatus.targetNumber}</span>.
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={testingWa}
            onClick={handleTestWhatsApp}
            className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 border border-white/40 bg-ink px-4 text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-white hover:bg-white hover:text-ink disabled:opacity-50"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            {testingWa ? 'Sending…' : 'Send Test Alert'}
          </button>
        </div>
      )}

      {/* Filters Toolbar */}
      <div className="flex flex-col gap-3 border border-line bg-surface p-4 lg:flex-row lg:items-center lg:justify-between">
        <label className="flex flex-1 items-center gap-2.5 border border-line bg-ink px-3.5 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-muted" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order #, customer name, email or Paystack ref…"
            className="w-full bg-transparent text-xs text-white outline-none placeholder:text-muted"
          />
        </label>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter by payment status"
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="field !w-auto !py-2.5 !text-xs uppercase tracking-wider"
          >
            {PAYMENT_FILTERS.map((s) => (
              <option key={s} value={s}>
                Payment: {s}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by fulfilment status"
            value={orderFilter}
            onChange={(e) => setOrderFilter(e.target.value)}
            className="field !w-auto !py-2.5 !text-xs uppercase tracking-wider"
          >
            <option value="all">Fulfilment: all</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                Fulfilment: {s.replace('_', ' ')}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={load}
            className="inline-flex min-h-10 items-center gap-1.5 border border-line px-3.5 text-xs uppercase tracking-widest text-muted hover:border-white hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <Spinner label="Loading orders" />
      ) : error ? (
        <div className="flex flex-col gap-4 border border-red-500/40 bg-red-500/10 p-5 text-sm text-red-300 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-semibold uppercase tracking-wider">Order Access Restricted</p>
              <p className="mt-1 text-xs leading-relaxed text-red-200/80">{error}</p>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={async () => { await signOut(); window.location.reload(); }}
              className="border border-white/40 bg-ink px-4 py-2 text-xs uppercase tracking-widest text-white hover:bg-white hover:text-ink"
            >
              Sign out & re-login
            </button>
          </div>
        </div>
      ) : orders.length === 0 ? (
        <div className="border border-line bg-surface px-6 py-16 text-center">
          <Package className="mx-auto h-8 w-8 text-muted" />
          <p className="display mt-3 text-2xl">No orders found</p>
          <p className="mt-1 text-xs text-muted">Orders matching your filters will appear here once placed.</p>
        </div>
      ) : (
        <div className="overflow-x-auto border border-line bg-surface">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead>
              <tr className="border-b border-line bg-ink text-[0.62rem] uppercase tracking-[0.2em] text-muted">
                <th className="px-4 py-3.5 font-normal">Order</th>
                <th className="px-4 py-3.5 font-normal">Customer</th>
                <th className="px-4 py-3.5 font-normal">Items</th>
                <th className="px-4 py-3.5 font-normal">Total</th>
                <th className="px-4 py-3.5 font-normal">Payment</th>
                <th className="px-4 py-3.5 font-normal">Fulfilment</th>
                <th className="px-4 py-3.5 font-normal text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {orders.map((order) => (
                <tr key={order.id} className="transition-colors hover:bg-card/60">
                  <td className="px-4 py-3.5 align-top">
                    <p className="font-mono text-xs font-semibold text-white">{order.order_number}</p>
                    <p className="mt-0.5 font-mono text-[0.65rem] text-muted">{order.payment_reference}</p>
                    <p className="mt-0.5 text-[0.65rem] text-muted">{formatDate(order.created_at)}</p>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <p className="font-medium text-white">{order.customer_name}</p>
                    <p className="text-muted">{order.customer_email}</p>
                    <p className="text-muted">{order.customer_phone}</p>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <p className="text-white">
                      {(order.order_items || []).reduce((s, i) => s + Number(i.quantity || 0), 0)} piece(s)
                    </p>
                    <p className="mt-0.5 line-clamp-1 max-w-[180px] text-[0.68rem] text-muted">
                      {(order.order_items || []).map((i) => i.product_name).join(', ')}
                    </p>
                  </td>
                  <td className="px-4 py-3.5 align-top font-semibold text-white">
                    {formatPrice(order.total_amount)}
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <span className={`inline-block border px-2 py-0.5 text-[0.6rem] uppercase tracking-wider ${paymentBadgeCls(order.payment_status)}`}>
                      {order.payment_status}
                    </span>
                    {order.payment_channel && (
                      <p className="mt-1 text-[0.62rem] uppercase text-muted">{order.payment_channel}</p>
                    )}
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <select
                      aria-label={`Update status for ${order.order_number}`}
                      value={order.order_status}
                      disabled={updatingId === order.id}
                      onChange={(e) => handleStatusChange(order, e.target.value)}
                      className={`border px-2 py-1 text-[0.65rem] uppercase tracking-wider outline-none ${orderBadgeCls(order.order_status)}`}
                    >
                      {ORDER_STATUSES.map((st) => (
                        <option key={st} value={st} className="bg-surface text-white">
                          {st.replace('_', ' ')}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3.5 text-right align-top">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedOrder(order)}
                        className="inline-flex h-9 items-center gap-1.5 border border-line px-3 text-[0.65rem] uppercase tracking-widest text-white hover:border-white"
                      >
                        <Eye className="h-3.5 w-3.5" /> Details
                      </button>
                      {order.payment_status === 'paid' && (
                        <button
                          type="button"
                          title="Download PDF Receipt"
                          onClick={() =>
                            generateReceiptPdf({ ...order, items: order.order_items || [] }).catch((e) =>
                              toast(e.message, 'error'),
                            )
                          }
                          className="flex h-9 w-9 items-center justify-center border border-line text-white hover:border-white"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Order Detail Drawer / Modal */}
      {selectedOrder && (
        <div
          onClick={() => setSelectedOrder(null)}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto border border-line bg-surface p-6 md:p-8"
          >
            <div className="flex items-start justify-between border-b border-line pb-4">
              <div>
                <p className="eyebrow">Order Inspection</p>
                <h2 className="display mt-1 text-3xl">{selectedOrder.order_number}</h2>
                <p className="mt-1 font-mono text-xs text-muted">Ref: {selectedOrder.payment_reference}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                aria-label="Close order details"
                className="flex h-10 w-10 items-center justify-center border border-line text-muted hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 grid gap-5 border-b border-line pb-5 sm:grid-cols-2 text-xs">
              <div className="space-y-1">
                <p className="eyebrow">Customer</p>
                <p className="text-sm font-semibold text-white">{selectedOrder.customer_name}</p>
                <p className="text-muted">{selectedOrder.customer_email}</p>
                <p className="text-muted">{selectedOrder.customer_phone}</p>
              </div>
              <div className="space-y-1">
                <p className="eyebrow">Delivery Destination</p>
                <p className="text-sm font-semibold text-white">
                  {[selectedOrder.delivery_neighbourhood, selectedOrder.delivery_lga, selectedOrder.delivery_city, selectedOrder.delivery_state]
                    .filter(Boolean)
                    .join(', ')}
                </p>
                <p className="text-muted">
                  {selectedOrder.delivery_address}
                  {selectedOrder.delivery_country ? ` · ${selectedOrder.delivery_country}` : ''}
                </p>
                {selectedOrder.nearest_bus_stop && (
                  <p className="text-muted">
                    Nearest Bus Stop: <span className="text-white">{selectedOrder.nearest_bus_stop}</span>
                  </p>
                )}
                {selectedOrder.delivery_instructions && (
                  <p className="italic text-muted">Note: {selectedOrder.delivery_instructions}</p>
                )}
              </div>
            </div>

            <div className="mt-5 border-b border-line pb-5">
              <p className="eyebrow mb-3">Items</p>
              <ul className="divide-y divide-line">
                {(selectedOrder.order_items || []).map((it) => (
                  <li key={it.id} className="flex items-center gap-3 py-3 text-xs">
                    {it.product_image && (
                      <div className="h-14 w-12 shrink-0 border border-line bg-white">
                        <SafeImage src={it.product_image} alt={it.product_name} className="h-full w-full object-contain" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold uppercase text-white">{it.product_name}</p>
                      <p className="text-muted">
                        {[it.selected_size, it.selected_colour, `Qty ${it.quantity}`].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <p className="font-semibold text-white">{formatPrice(it.total_price)}</p>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2 text-xs">
              <div className="space-y-1.5 border border-line bg-ink p-4">
                <p className="eyebrow">Payment Details</p>
                <p>Status: <strong className="uppercase text-white">{selectedOrder.payment_status}</strong></p>
                <p>Channel: <strong className="uppercase text-white">{selectedOrder.payment_channel || '—'}</strong></p>
                <p>Paystack ID: <strong className="font-mono text-white">{selectedOrder.paystack_transaction_id || '—'}</strong></p>
                <p>Paid At: <strong className="text-white">{formatDate(selectedOrder.paid_at)}</strong></p>
                <p>
                  WhatsApp Alert:{' '}
                  <strong className={selectedOrder.owner_notified_at ? 'text-emerald-300' : 'text-amber-300'}>
                    {selectedOrder.owner_notified_at
                      ? `Sent (${selectedOrder.owner_notification_channel || 'whatsapp'} · ${formatDate(selectedOrder.owner_notified_at)})`
                      : selectedOrder.owner_notification_error
                        ? `Failed: ${selectedOrder.owner_notification_error}`
                        : 'Not sent'}
                  </strong>
                </p>
              </div>
              <div className="space-y-1.5 border border-line bg-ink p-4">
                <p className="eyebrow">Totals</p>
                <p className="flex justify-between"><span>Subtotal:</span><span>{formatPrice(selectedOrder.subtotal)}</span></p>
                <p className="flex justify-between"><span>Delivery:</span><span>{formatPrice(selectedOrder.delivery_fee)}</span></p>
                {Number(selectedOrder.discount) > 0 && (
                  <p className="flex justify-between text-emerald-400">
                    <span>Discount:</span>
                    <span>−{formatPrice(selectedOrder.discount)}</span>
                  </p>
                )}
                <p className="flex justify-between border-t border-line pt-2 text-sm font-bold text-white">
                  <span>Total:</span>
                  <span>{formatPrice(selectedOrder.total_amount)}</span>
                </p>
              </div>
            </div>

            {selectedOrder.payment_status === 'paid' && (
              <div className="mt-6 flex flex-wrap justify-end gap-3">
                <button
                  type="button"
                  disabled={resendingWa}
                  onClick={() => handleResendOrderWhatsApp(selectedOrder.id)}
                  className="inline-flex min-h-11 items-center gap-2 border border-line bg-ink px-4 text-xs font-semibold uppercase tracking-[0.18em] text-white hover:border-white disabled:opacity-50"
                >
                  <MessageCircle className="h-4 w-4" />
                  {resendingWa ? 'Sending…' : selectedOrder.owner_notified_at ? 'Resend WhatsApp Alert' : 'Send WhatsApp Alert'}
                </button>
                <button
                  type="button"
                  onClick={() => generateReceiptPdf({ ...selectedOrder, items: selectedOrder.order_items || [] })}
                  className="inline-flex min-h-11 items-center gap-2 bg-white px-5 text-xs font-semibold uppercase tracking-[0.2em] text-ink hover:bg-accent"
                >
                  <Download className="h-4 w-4" /> Download PDF Receipt
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
