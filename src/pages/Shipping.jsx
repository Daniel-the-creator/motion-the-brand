import Button from '../components/ui/Button';
import { useUI } from '../context/UIContext';

const SECTIONS = [
  { title: 'Online Checkout', body: 'Pay securely online in Nigerian Naira (NGN) via Paystack using Card, Bank Transfer, or USSD. Verified payments immediately generate your order number and downloadable A4 PDF receipt.' },
  { title: 'Delivery within Nigeria', body: 'Oyo State: ₦1,500–₦4,000 depending on landmark distance (₦1,500 close Ibadan landmarks, ₦3,000 mid-distance, ₦4,000 far/outer towns). Lagos, Ogun & Osun: ₦4,500. Other states: ₦6,000. FREE shipping over ₦150,000.' },
  { title: 'International shipping', body: 'We ship worldwide on request. Reach out via our WhatsApp or Snapchat concierge with your location and we will quote international shipping rates.' },
  { title: 'Exchanges', body: 'Wrong size? Message us within 7 days of delivery with your order number. Items must be unworn with original tags attached.' },
];

export default function Shipping() {
  const { openSizeGuide } = useUI();
  return (
    <div className="container-x pb-10 pt-32 md:pt-40">
      <p className="eyebrow mb-3">Information</p>
      <h1 className="display text-5xl md:text-9xl">Shipping</h1>
      <div className="mt-14 grid max-w-4xl gap-px border border-line bg-line md:grid-cols-2">
        {SECTIONS.map((s) => (
          <div key={s.title} className="bg-surface p-8">
            <h2 className="display text-2xl">{s.title}</h2>
            <p className="mt-4 text-sm leading-relaxed text-muted">{s.body}</p>
          </div>
        ))}
      </div>
      <div className="mt-10 flex flex-wrap gap-3">
        <Button onClick={openSizeGuide} variant="outline">Size guide</Button>
        <Button to="/receipt" variant="outline">Find Order Receipt</Button>
        <Button to="/contact" variant="ghost">Contact us</Button>
      </div>
    </div>
  );
}
