import Button from '../components/ui/Button';
import { useUI } from '../context/UIContext';
import { SITE } from '../config/site';
import { STUDIO_PICKUP } from '../config/shipping';

const SECTIONS = [
  {
    title: 'In-Stock Availability & Checkout',
    body: 'All listed ready-to-wear pieces are currently in stock and ship within 24 hours of payment confirmation (excluding items explicitly tagged Pre-Order Booking or Sold Out). Pay securely in NGN via Paystack (Card, Bank Transfer, or USSD) to receive an instant order number and downloadable A4 PDF receipt.',
  },
  {
    title: 'Delivery Timelines & Studio Pickup',
    body: `Studio Pickup (${STUDIO_PICKUP.location}): FREE (₦0, ${STUDIO_PICKUP.eta.toLowerCase()}). Oyo State delivery: 2–3 working days (₦1,500–₦4,000 depending on landmark distance). Lagos, Ogun & Osun: 2–4 working days (₦4,500). Other Nigerian states & FCT Abuja: 3–7 working days (₦12,000). FREE nationwide shipping on orders of ₦150,000+. International courier: 7–14 working days on quote.`,
  },
  {
    title: 'Return & Exchange Policy',
    body: 'Returns and size exchanges are accepted within 7 calendar days of delivery, return or exchanges based on size on branded clothes are not accepted. Items must be unworn, unwashed, and include original MOTION tags and packaging. Damaged or incorrect items sent by us are replaced or picked up at zero cost to you.',
  },
  {
    title: 'Cancellation & Refund Policy',
    body: `Orders may be cancelled for a 100% full refund any time before dispatch by contacting ${SITE.contact.email} or ${SITE.contact.phone} with your order number. Approved cancellations and inspected returns are refunded via Paystack to your original payment method within 3–7 business days.`,
  },
];

export default function Shipping() {
  const { openSizeGuide } = useUI();
  return (
    <div className="container-x pb-10 pt-32 md:pt-40">
      <p className="eyebrow mb-3">Shipping, Returns & Refunds</p>
      <h1 className="display text-5xl md:text-8xl">Shipping & Policies</h1>
      <p className="mt-4 max-w-2xl text-sm text-muted">
        Dispatched from {SITE.contact.address} · Customer Care: {SITE.contact.phone} · {SITE.contact.email}
      </p>
      <div className="mt-12 grid max-w-5xl gap-px border border-line bg-line md:grid-cols-2">
        {SECTIONS.map((s) => (
          <div key={s.title} className="bg-surface p-8">
            <h2 className="display text-2xl">{s.title}</h2>
            <p className="mt-4 text-sm leading-relaxed text-muted">{s.body}</p>
          </div>
        ))}
      </div>
      <div className="mt-10 flex flex-wrap gap-3">
        <Button to="/policies" variant="primary">Full Policy Details</Button>
        <Button onClick={openSizeGuide} variant="outline">Size guide</Button>
        <Button to="/receipt" variant="outline">Find Order Receipt</Button>
        <Button to="/contact" variant="ghost">Contact us</Button>
      </div>
    </div>
  );
}
