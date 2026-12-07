import Button from '../components/ui/Button';
import { SITE } from '../config/site';
import { STUDIO_PICKUP } from '../config/shipping';

const POLICY_SECTIONS = [
  {
    id: 'shipping',
    eyebrow: '01 · Dispatch & Timelines',
    title: 'Shipping Policy',
    points: [
      'Stock Availability: All listed ready-to-wear pieces are currently in stock and ready for dispatch unless explicitly marked "Pre-Order Booking" or "Sold Out" on the product page.',
      `Studio Pickup (Free — ${STUDIO_PICKUP.location}): Customers can select "Pick Up at Studio (₦0)" at checkout to collect their order directly in Ibadan with zero delivery fee. Pickup orders are ${STUDIO_PICKUP.eta.toLowerCase()}.`,
      'Order Processing: Verified orders placed via Paystack are processed and prepared for dispatch within 24 hours (Monday – Saturday).',
      'Oyo State Delivery (Ibadan Zones 1–6): 1–3 working days. Zone 1 – Very close (Apata, Odo Ona): ₦2,000 · Zone 2 – Nearby (Challenge, New Garage, Ring Road, Oluyole Estate, Elebu): ₦2,500 · Zone 3 – Moderate (Dugbe, Molete, Oke Ado, Mokola, Oja Oba): ₦4,000 · Zone 4 – Far (Bodija, UI, Agbowo, Sango, Eleyele, Ologuneru): ₦5,500 · Zone 5 – Very far (Akobo, General Gas, Bashorun, Olodo, Iwo Road): ₦6,000 · Zone 6 – Extreme (Ojoo, Moniya, Akinyele, Apete, Ajibode, Egbeda): ₦7,000. All other Oyo locations are on quote.',
      'Lagos, Ogun & Osun (Driver Hub — ₦6,000): 2–4 working days via designated single driver pickup point per state (Sango / Abule-Egba for Lagos, Abeokuta Kuto for Ogun, Osogbo Olaiya for Osun).',
      'Other Nigerian States (Abuja & Nationwide — On Quote): Orders outside Oyo, Lagos, Ogun, and Osun are delivered on quote. Message us on WhatsApp or Snapchat (@diles_22) for your exact courier rate.',
      'Free Shipping: Orders of ₦150,000 or more qualify automatically for free delivery within active states.',
      'International Shipping: Worldwide delivery takes 7–14 working days; contact us for an exact courier quote prior to ordering.',
    ],
  },
  {
    id: 'cancellation',
    eyebrow: '02 · Before Dispatch',
    title: 'Cancellation Policy',
    points: [
      `Customers may cancel an order free of charge at any time before the order status moves to "Shipped" / dispatched.`,
      `To request a cancellation, contact our support desk immediately via email (${SITE.contact.email}) or phone/WhatsApp (${SITE.contact.phone}) with your Order Number (e.g. ORD-0001) and Paystack payment reference.`,
      'Approved pre-dispatch cancellations receive a 100% full refund back to the original payment method.',
      'Once an order has already been handed to our dispatch courier, it can no longer be cancelled and will instead fall under our Return & Exchange Policy upon delivery.',
    ],
  },
  {
    id: 'returns',
    eyebrow: '03 · Size & Quality Guarantee',
    title: 'Return & Exchange Policy',
    points: [
      'Returns and size exchanges are  accepted within 7 calendar days from the date of delivery.Note that if it is a branded cloth, return based on size will not be accepted',
      'Returned items must be unworn, unwashed, free of stains/odour, with original tags and MOTION packaging intact.',
      'If you received a damaged, defective, or incorrect item/size due to our error, MOTION covers 100% of the return pickup and replacement shipping cost.',
      'For preference or size-change returns where the correct ordered item was delivered, the customer covers return courier costs within Oyo State or nationwide.',
    ],
  },
  {
    id: 'refunds',
    eyebrow: '04 · Paystack Refunds',
    title: 'Refund Policy',
    points: [
      'Returned items are inspected within 2 business days of receipt at our Ibadan studio.',
      'Once a return or cancellation is approved, refunds are processed immediately back to your original Paystack payment method (card or bank account).',
      'Depending on your bank or card issuer, refunded funds typically reflect within 3–7 business days.',
      'Pre-order booking items cancelled before production cut-off or delayed beyond our stated fulfillment window are eligible for a full refund.',
    ],
  },
];

export default function Policies() {
  return (
    <div className="container-x pb-16 pt-32 md:pt-40">
      <p className="eyebrow mb-3">Store Policies & Customer Care</p>
      <h1 className="display max-w-4xl text-5xl md:text-8xl">Shipping, Returns & Refunds</h1>
      <p className="mt-5 max-w-2xl text-sm leading-relaxed text-muted">
        MOTION operates out of {SITE.contact.address}. Every order includes transparent delivery timelines, verified Paystack checkout, and straightforward cancellation, return, and refund protections.
      </p>

      <div className="mt-12 space-y-6">
        {POLICY_SECTIONS.map((sec) => (
          <section key={sec.id} id={sec.id} className="border border-line bg-surface p-6 md:p-10">
            <p className="eyebrow">{sec.eyebrow}</p>
            <h2 className="display mt-2 text-2xl md:text-4xl">{sec.title}</h2>
            <ul className="mt-5 space-y-3 text-sm leading-relaxed text-accent">
              {sec.points.map((pt, i) => (
                <li key={i} className="flex gap-3">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 bg-white" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {/* Clear Business Contact Block */}
      <section className="mt-8 border border-line bg-ink p-6 md:p-10">
        <p className="eyebrow">Official Support & Return Address</p>
        <h2 className="display mt-2 text-2xl md:text-3xl">Contact MOTION</h2>
        <div className="mt-4 grid gap-4 text-sm text-muted sm:grid-cols-3">
          <div>
            <p className="text-[0.65rem] uppercase tracking-widest text-white">Location</p>
            <p className="mt-1">{SITE.contact.address}</p>
          </div>
          <div>
            <p className="text-[0.65rem] uppercase tracking-widest text-white">Phone / WhatsApp</p>
            <p className="mt-1">
              <a href={`tel:${SITE.contact.phone.replace(/\s/g, '')}`} className="hover:text-white">
                {SITE.contact.phone}
              </a>
            </p>
          </div>
          <div>
            <p className="text-[0.65rem] uppercase tracking-widest text-white">Email</p>
            <p className="mt-1">
              <a href={`mailto:${SITE.contact.email}`} className="hover:text-white">
                {SITE.contact.email}
              </a>
            </p>
          </div>
        </div>
      </section>

      <div className="mt-10 flex flex-wrap gap-3">
        <Button to="/shop">Shop In-Stock Pieces</Button>
        <Button to="/shipping" variant="outline">Delivery Rates</Button>
        <Button to="/contact" variant="ghost">Contact Support</Button>
      </div>
    </div>
  );
}
