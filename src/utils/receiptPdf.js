import { LOGO_SRC } from '../config/images.js';

function formatNairaPdf(amount) {
  const n = Number(amount) || 0;
  // ASCII-safe "NGN" prefix for standard PDF Helvetica font glyph reliability
  return `NGN ${n.toLocaleString('en-NG')}`;
}

function formatDateTime(iso) {
  if (!iso) return 'Pending';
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

async function loadLogoDataUrl() {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return null;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = LOGO_SRC;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 200;
    canvas.height = img.naturalHeight || 200;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return {
      dataUrl: canvas.toDataURL('image/png'),
      ratio: canvas.width / Math.max(1, canvas.height),
    };
  } catch {
    return null;
  }
}

export function getReceiptFilename(orderNumber) {
  const clean = String(orderNumber || 'ORDER').replace(/[^A-Z0-9_-]/gi, '');
  return `Receipt-${clean}.pdf`;
}

/**
 * Generates a formatted A4 PDF receipt for a verified PAID order.
 * Refuses to generate a "PAID" receipt unless payment_status === 'paid'.
 */
export async function generateReceiptPdf(receipt, { returnDoc = false } = {}) {
  if (!receipt || receipt.payment_status !== 'paid') {
    throw new Error('Official PDF receipts can only be generated for verified paid orders.');
  }

  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = 16;

  // Top Header Band (#080808 dark luxury header)
  doc.setFillColor(8, 8, 8);
  doc.rect(0, 0, pageWidth, 42, 'F');

  const logo = await loadLogoDataUrl();
  let textStartX = margin;
  if (logo?.dataUrl) {
    const h = 16;
    const w = Math.min(28, h * logo.ratio);
    doc.addImage(logo.dataUrl, 'PNG', margin, 13, w, h);
    textStartX = margin + w + 5;
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('MOTION', textStartX, 21);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(197, 197, 197);
  doc.text('BUILT TO MOVE · HEAVYWEIGHT STREETWEAR', textStartX, 27);

  // Right side of header: Receipt badge
  doc.setFillColor(16, 185, 129); // Emerald verified pill
  doc.roundedRect(pageWidth - margin - 42, 13, 42, 8, 1.5, 1.5, 'F');
  doc.setTextColor(8, 8, 8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('PAYMENT SUCCESSFUL', pageWidth - margin - 21, 18.2, { align: 'center' });

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9.5);
  doc.text(`ORDER: ${receipt.order_number}`, pageWidth - margin, 29, { align: 'right' });

  y = 52;

  // Receipt Meta Strip
  doc.setDrawColor(225, 225, 225);
  doc.setFillColor(248, 248, 248);
  doc.rect(margin, y, contentWidth, 22, 'FD');

  const colW = contentWidth / 3;
  doc.setTextColor(110, 110, 110);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('PAYMENT REFERENCE', margin + 4, y + 6);
  doc.text('TRANSACTION DATE', margin + colW + 4, y + 6);
  doc.text('PAYMENT METHOD', margin + colW * 2 + 4, y + 6);

  doc.setTextColor(20, 20, 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const refLines = doc.splitTextToSize(String(receipt.payment_reference || '-'), colW - 8);
  doc.text(refLines[0] || '-', margin + 4, y + 13);
  doc.text(formatDateTime(receipt.paid_at || receipt.created_at), margin + colW + 4, y + 13);

  const auth = receipt.payment_authorization || {};
  const methodLabel = receipt.payment_channel
    ? `${String(receipt.payment_channel).toUpperCase()}${auth.brand ? ` (${String(auth.brand).toUpperCase()}${auth.last4 ? ` •••• ${auth.last4}` : ''})` : ''}`
    : 'PAYSTACK VERIFIED';
  doc.text(doc.splitTextToSize(methodLabel, colW - 8)[0], margin + colW * 2 + 4, y + 13);

  y += 30;

  // Two-column Customer & Delivery details
  const halfW = (contentWidth - 8) / 2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(110, 110, 110);
  doc.text('BILLED TO CUSTOMER', margin, y);
  doc.text('DELIVERY DESTINATION', margin + halfW + 8, y);

  y += 5;
  doc.setTextColor(15, 15, 15);
  doc.setFontSize(10);
  doc.text(String(receipt.customer_name || ''), margin, y);
  const destHeader = [receipt.delivery_neighbourhood, receipt.delivery_lga, receipt.delivery_city, receipt.delivery_state]
    .filter(Boolean)
    .join(', ');
  const destLines = doc.splitTextToSize(destHeader, halfW);
  doc.text(destLines, margin + halfW + 8, y);

  y += Math.max(5, destLines.length * 4.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(65, 65, 65);
  doc.text(String(receipt.customer_email || ''), margin, y);

  const fullAddrStr = [
    receipt.delivery_address,
    receipt.nearest_bus_stop ? `Nearest Bus Stop: ${receipt.nearest_bus_stop}` : null,
    receipt.delivery_country || null,
  ]
    .filter(Boolean)
    .join(' · ');
  const addrLines = doc.splitTextToSize(fullAddrStr, halfW);
  doc.text(addrLines, margin + halfW + 8, y);

  doc.text(String(receipt.customer_phone || ''), margin, y + 5);

  const addrHeight = Math.max(10, addrLines.length * 4.5);
  y += addrHeight + 5;

  if (receipt.delivery_instructions) {
    doc.setFontSize(8.5);
    doc.setTextColor(95, 95, 95);
    const noteLines = doc.splitTextToSize(`Note: ${receipt.delivery_instructions}`, contentWidth);
    doc.text(noteLines, margin, y);
    y += noteLines.length * 4.5 + 3;
  }

  y += 4;

  // Items Table Header
  doc.setFillColor(20, 20, 20);
  doc.rect(margin, y, contentWidth, 9, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('ITEM & VARIANT', margin + 3, y + 6);
  doc.text('QTY', margin + 108, y + 6, { align: 'center' });
  doc.text('UNIT PRICE', margin + 140, y + 6, { align: 'right' });
  doc.text('TOTAL', pageWidth - margin - 3, y + 6, { align: 'right' });
  y += 12;

  // Items Rows
  doc.setFont('helvetica', 'normal');
  for (const item of receipt.items || []) {
    if (y > pageHeight - 55) {
      doc.addPage();
      y = 20;
    }

    const variantParts = [
      item.selected_size ? `Size: ${item.selected_size}` : null,
      item.selected_colour ? `Colour: ${item.selected_colour}` : null,
    ].filter(Boolean);

    doc.setTextColor(15, 15, 15);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    const nameLines = doc.splitTextToSize(String(item.product_name || 'Item'), 95);
    doc.text(nameLines, margin + 3, y);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(String(item.quantity), margin + 108, y, { align: 'center' });
    doc.text(formatNairaPdf(item.unit_price), margin + 140, y, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.text(formatNairaPdf(item.total_price), pageWidth - margin - 3, y, { align: 'right' });

    let rowHeight = nameLines.length * 4.5;
    if (variantParts.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 100, 100);
      doc.text(variantParts.join('  |  '), margin + 3, y + rowHeight);
      rowHeight += 4.5;
    }

    y += rowHeight + 3;
    doc.setDrawColor(232, 232, 232);
    doc.line(margin, y, pageWidth - margin, y);
    y += 5;
  }

  // Totals Summary Box
  if (y > pageHeight - 60) {
    doc.addPage();
    y = 20;
  }

  y += 2;
  const summaryX = margin + contentWidth - 78;
  const summaryValX = pageWidth - margin - 3;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(80, 80, 80);
  doc.text('Subtotal', summaryX, y);
  doc.setTextColor(15, 15, 15);
  doc.text(formatNairaPdf(receipt.subtotal), summaryValX, y, { align: 'right' });
  y += 6;

  doc.setTextColor(80, 80, 80);
  doc.text('Delivery Fee', summaryX, y);
  doc.setTextColor(15, 15, 15);
  doc.text(Number(receipt.delivery_fee) === 0 ? 'FREE' : formatNairaPdf(receipt.delivery_fee), summaryValX, y, { align: 'right' });
  y += 6;

  if (Number(receipt.discount) > 0) {
    doc.setTextColor(16, 145, 95);
    doc.text(`Discount${receipt.discount_code ? ` (${receipt.discount_code})` : ''}`, summaryX, y);
    doc.text(`-${formatNairaPdf(receipt.discount)}`, summaryValX, y, { align: 'right' });
    y += 6;
  }

  doc.setDrawColor(20, 20, 20);
  doc.setLineWidth(0.5);
  doc.line(summaryX, y, pageWidth - margin, y);
  y += 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(8, 8, 8);
  doc.text('TOTAL PAID', summaryX, y);
  doc.text(formatNairaPdf(receipt.total_amount), summaryValX, y, { align: 'right' });

  // Footer Bar
  doc.setDrawColor(225, 225, 225);
  doc.setLineWidth(0.2);
  doc.line(margin, pageHeight - 24, pageWidth - margin, pageHeight - 24);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(120, 120, 120);
  doc.text(
    'MOTION — BUILT TO MOVE · Verified Digital Receipt · Ibadan, Oyo State, Nigeria · +234 704 567 8882',
    pageWidth / 2,
    pageHeight - 17,
    { align: 'center' },
  );
  doc.text(
    `Order ${receipt.order_number} · Ref ${receipt.payment_reference}`,
    pageWidth / 2,
    pageHeight - 12,
    { align: 'center' },
  );

  if (returnDoc) return doc;
  doc.save(getReceiptFilename(receipt.order_number));
  return doc;
}
