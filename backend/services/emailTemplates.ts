/** Renders platform emails for account and order events without exposing internal access decisions. */
import type { EmailMessage } from './email.js';

// GreenFarm's colours, as used on the storefront (the navbar green, the orange buttons and the cream page).
const GREEN = '#1d3a24';
const LEAF = '#16a34a';
const ORANGE = '#e96500';
const CREAM = '#fcf8f2';
const TEXT = '#2b3a2e';
const MUTED = '#5d6a5f';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

/**
 * The frame every GreenFarm email shares: the wordmark, a white card holding `content`, and a footer line. Tables
 * and inline styles, because that is what email programs render reliably. The wordmark is text, not an image, so it
 * shows even when images are blocked. `preview` is the line inboxes show next to the subject: plain text, escaped
 * here (it can hold a seller's or rider's own words), so callers pass it as it is and never escape it themselves.
 */
function layout({ subject, preview, content, footer }: { subject: string; preview: string; content: string; footer: string }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${CREAM};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${CREAM};">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
        <tr>
          <td align="center" style="padding:0 0 24px;font-family:Arial,Helvetica,sans-serif;font-size:26px;font-weight:700;letter-spacing:-0.5px;color:${GREEN};">
            Green<span style="color:${LEAF};">Farm</span>
          </td>
        </tr>
        <tr>
          <td style="background:#ffffff;border:1px solid #ece2d3;border-radius:16px;padding:36px 32px;font-family:Arial,Helvetica,sans-serif;color:${TEXT};">
            ${content}
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:20px 16px 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:${MUTED};">
            GreenFarm, fresh groceries delivered across Ghana.<br>${footer}
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

interface PasswordResetEmail {
  to: string;
  /** Which account the link is for: somebody can shop and deliver with the same email. */
  account: 'customer' | 'partner';
  /** Their first name, for the greeting. */
  name: string;
  link: string;
  minutes: number;
}

/** The password reset email: plain text and a responsive HTML version. */
export function passwordResetEmail({ to, account, name, link, minutes }: PasswordResetEmail): EmailMessage {
  const accountName = account === 'partner' ? 'GreenFarm delivery partner account' : 'GreenFarm account';
  const greeting = name ? `Hi ${name},` : 'Hello,';
  const subject = 'Reset your GreenFarm password';
  const text = [
    greeting,
    '',
    `We received a request to reset the password for your ${accountName}.`,
    'Open this link to choose a new password:',
    '',
    link,
    '',
    `The link works once and expires in ${minutes} minutes.`,
    '',
    "If you didn't ask to reset your password, you can ignore this email. Your password stays the same and nobody can change it without this link.",
    '',
    'GreenFarm',
    'Fresh groceries delivered across Ghana',
  ].join('\n');

  const safeLink = escapeHtml(link);
  const html = layout({
    subject,
    preview: `Choose a new password for your ${accountName}. The link expires in ${minutes} minutes.`,
    content: `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${GREEN};">Reset your password</h1>
            <p style="margin:0 0 12px;font-size:16px;line-height:1.6;">${escapeHtml(greeting)}</p>
            <p style="margin:0 0 24px;font-size:16px;line-height:1.6;">We received a request to reset the password for your ${accountName}. Use the button below to choose a new one.</p>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;">
              <tr>
                <td align="center" bgcolor="${ORANGE}" style="border-radius:999px;">
                  <a href="${safeLink}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;">Reset Password</a>
                </td>
              </tr>
            </table>
            <p style="margin:0 0 24px;padding:12px 16px;background:#fff7ed;border-radius:10px;font-size:14px;line-height:1.5;color:#7c2d12;">This link works once and expires in <strong>${minutes} minutes</strong>.</p>
            <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:${MUTED};">If the button doesn't work, copy this link into your browser:</p>
            <p style="margin:0 0 24px;font-size:13px;line-height:1.5;word-break:break-all;"><a href="${safeLink}" target="_blank" rel="noopener noreferrer" style="color:${LEAF};">${safeLink}</a></p>
            <p style="margin:0;font-size:14px;line-height:1.6;color:${MUTED};">If you didn't ask to reset your password, you can ignore this email. Your password stays the same and nobody can change it without this link.</p>`,
    footer: `You received this email because a password reset was requested for ${escapeHtml(to)}.`,
  });
  return { to, subject, text, html };
}

const money = (value: number) => value.toLocaleString('en-GH', { style: 'currency', currency: 'GHS' });

interface Bought {
  items: { name: string; unit: string; price: number; quantity: number }[];
  subtotal: number; deliveryFee: number; tax: number; total: number;
}

/** An order's items and amounts, as the order receipt and the payment receipt both show them. */
function itemsAndAmounts({ items, subtotal, deliveryFee, tax, total }: Bought, totalLabel = 'Total') {
  const delivery = deliveryFee ? money(deliveryFee) : 'Free';
  const cell = 'padding:10px 0;border-bottom:1px solid #f0e8dc;font-size:15px;line-height:1.4;';
  const itemRow = (item: Bought['items'][number]) => `<tr>
                <td style="${cell}">${escapeHtml(item.name)}<br><span style="font-size:13px;color:${MUTED};">${item.quantity} x ${escapeHtml(money(item.price))} / ${escapeHtml(item.unit)}</span></td>
                <td align="right" style="${cell}white-space:nowrap;vertical-align:top;">${escapeHtml(money(item.price * item.quantity))}</td>
              </tr>`;
  const sum = (label: string, value: string, strong = false) => `<tr>
                <td style="padding:4px 0;font-size:${strong ? 17 : 14}px;${strong ? `font-weight:700;color:${GREEN};` : `color:${MUTED};`}">${label}</td>
                <td align="right" style="padding:4px 0;font-size:${strong ? 17 : 14}px;white-space:nowrap;${strong ? `font-weight:700;color:${GREEN};` : `color:${MUTED};`}">${escapeHtml(value)}</td>
              </tr>`;
  return {
    text: [
      ...items.map((item) => `${item.quantity} x ${item.name} (${item.unit}): ${money(item.price * item.quantity)}`),
      '',
      `Subtotal: ${money(subtotal)}`,
      `Delivery: ${delivery}`,
      ...(tax ? [`Tax: ${money(tax)}`] : []),
      `${totalLabel}: ${money(total)}`,
    ],
    html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px;">
              ${items.map(itemRow).join('\n              ')}
            </table>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;">
              ${sum('Subtotal', money(subtotal))}
              ${sum('Delivery', delivery)}
              ${tax ? sum('Tax', money(tax)) : ''}
              ${sum(totalLabel, money(total), true)}
            </table>`,
  };
}

/** What a payment receipt says happened: delivered or collected and paid in cash, mobile money confirmed, or corrected to cash. */
export type PaymentReceiptEvent = 'delivered' | 'collected' | 'confirmed' | 'corrected';
interface PaymentReceiptEmail extends Bought {
  to: string; name: string; number: string; event: PaymentReceiptEvent;
  receipt: { number: string; paidBy: string };
  paidAt: Date;
  /** The mobile money transaction ID, or "" for cash. */
  reference: string;
  /** Who collected the order, when the customer sent their own rider. */
  collector: string;
  seller?: string;
  /** The receipt's page on the storefront; null when the public address isn't usable. */
  link: string | null;
}

/** The receipt for a payment: what was bought, how much was paid, how and when. Sent once the money is certain (services/receipts.ts). */
export function paymentReceiptEmail({ to, name, number, event, receipt, paidAt, reference, collector, seller, link, ...bought }: PaymentReceiptEmail): EmailMessage {
  const greeting = name ? `Hi ${name},` : 'Hello,';
  const subject = `Your receipt for GreenFarm order #${number}`;
  const total = money(bought.total);
  const lead = {
    delivered: `Your order #${number} has been delivered, and we received your cash payment of ${total}.`,
    collected: `Your rider${collector ? `, ${collector},` : ''} collected your order #${number} from GreenFarm, and we received your cash payment of ${total}.`,
    confirmed: `We received your mobile money payment of ${total} for order #${number}.`,
    corrected: `Your payment of ${total} for order #${number} is now recorded as cash. Please contact GreenFarm if this is wrong.`,
  }[event];
  // Ghana keeps UTC all year.
  const facts: [string, string][] = [
    ['Receipt number', receipt.number],
    ['Date paid', paidAt.toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })],
    ['Paid by', receipt.paidBy],
    ...(reference ? [['Transaction ID', reference] as [string, string]] : []),
    ...(seller ? [['Sold by', seller] as [string, string]] : []),
  ];
  const amounts = itemsAndAmounts(bought, 'Total paid');
  const thanks = 'Thank you for shopping with GreenFarm. We hope you enjoy your groceries.';
  const text = [greeting, '', lead, '', ...facts.map(([label, value]) => `${label}: ${value}`), '', ...amounts.text, '', thanks,
    ...(link ? ['', `View or print your receipt: ${link}`] : []), '', 'GreenFarm', 'Fresh groceries delivered across Ghana'].join('\n');
  const html = layout({
    subject,
    preview: `${receipt.number}: ${total} paid. ${lead}`,
    content: `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${GREEN};">Your receipt</h1>
            <p style="margin:0 0 12px;font-size:16px;line-height:1.6;">${escapeHtml(greeting)}</p>
            <p style="margin:0 0 20px;font-size:16px;line-height:1.6;">${escapeHtml(lead)}</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;padding:8px 16px;background:#f4f8f1;border-radius:10px;">
              ${facts.map(([label, value]) => `<tr>
                <td style="padding:4px 12px 4px 0;font-size:14px;color:${MUTED};white-space:nowrap;vertical-align:top;">${label}</td>
                <td align="right" style="padding:4px 0;font-size:14px;font-weight:700;color:${TEXT};word-break:break-word;">${escapeHtml(value)}</td>
              </tr>`).join('\n              ')}
            </table>
            ${amounts.html}
            ${link ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">
              <tr>
                <td align="center" bgcolor="${ORANGE}" style="border-radius:999px;">
                  <a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;">View or print your receipt</a>
                </td>
              </tr>
            </table>` : ''}
            <p style="margin:0;font-size:14px;line-height:1.6;color:${MUTED};">${thanks}</p>`,
    footer: `You received this receipt for an order placed with the GreenFarm account for ${escapeHtml(to)}.`,
  });
  return { to, subject, text, html };
}

interface OrderPlacedEmail extends Bought {
  to: string;
  /** The customer's first name, for the greeting. */
  name: string;
  /** The short reference customers see, e.g. D67DAC12. */
  number: string;
  address: { fullName?: string | null; addressLine1?: string | null; addressLine2?: string | null; landmark?: string | null; city?: string | null; region?: string | null };
  /** The order's page on the storefront; null when the public address isn't usable (the email then has no button). */
  link: string | null;
  confirmWithinHours: number;
  /** For a pre-order: when it is expected, as "around 12 January 2027". The receipt then promises no confirmation time. */
  expected?: string;
  /** The seller's name, for an order from an independent seller (vendor checkout). Left out for GreenFarm's own. */
  seller?: string;
}

/** The receipt sent when a customer places an order: what they bought, what they will pay, and where it is going. */
export function orderPlacedEmail({ to, name, number, items, subtotal, deliveryFee, tax, total, address, link, confirmWithinHours, seller, expected }: OrderPlacedEmail): EmailMessage {
  const greeting = name ? `Hi ${name},` : 'Hello,';
  const subject = `We received your GreenFarm ${expected ? 'pre-order' : 'order'} #${number}`;
  const amounts = itemsAndAmounts({ items, subtotal, deliveryFee, tax, total });
  const place = [address.addressLine1, address.addressLine2, address.landmark, address.city, address.region].map((part) => part?.trim()).filter(Boolean) as string[];
  const next = expected ? `It is expected ${expected}. That date is an estimate.` : `${seller ? 'They' : 'We'} will confirm it within ${confirmWithinHours} hours.`;
  const received = expected
    ? `We have received your pre-order #${number}${seller ? ` from ${seller}` : ''}. ${next} We will email you when it arrives or if the date changes, and you can cancel free of charge until it is packed.`
    : seller
    ? `We have received your order #${number} from ${seller}. They will confirm it within ${confirmWithinHours} hours.`
    : `We have received your order #${number} and will confirm it within ${confirmWithinHours} hours.`;
  const cash = expected ? `There is nothing to pay now. You pay ${money(total)} when it is delivered.` : `Please have ${money(total)} ready when your groceries arrive.`;
  const text = [
    greeting,
    '',
    `Thank you for shopping with GreenFarm. ${received}`,
    '',
    ...amounts.text,
    '',
    `Payment: pay on delivery. ${cash}`,
    '',
    'Delivering to:',
    ...(address.fullName?.trim() ? [address.fullName.trim()] : []),
    ...place,
    ...(link ? ['', 'Follow your order here:', link] : []),
    '',
    'GreenFarm',
    'Fresh groceries delivered across Ghana',
  ].join('\n');

  const button = link ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;">
              <tr>
                <td align="center" bgcolor="${ORANGE}" style="border-radius:999px;">
                  <a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;">Track your order</a>
                </td>
              </tr>
            </table>` : '';
  const html = layout({
    subject,
    preview: `Order #${number}: ${money(total)}${seller ? ` from ${seller}` : ''}, pay on delivery. ${next}`,
    content: `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${GREEN};">Thank you for your ${expected ? 'pre-order' : 'order'}</h1>
            <p style="margin:0 0 12px;font-size:16px;line-height:1.6;">${escapeHtml(greeting)}</p>
            <p style="margin:0 0 24px;font-size:16px;line-height:1.6;">${escapeHtml(received).replace(`#${escapeHtml(number)}`, `<strong>#${escapeHtml(number)}</strong>`)}</p>
            ${amounts.html}
            <p style="margin:0 0 24px;padding:12px 16px;background:#fff7ed;border-radius:10px;font-size:14px;line-height:1.5;color:#7c2d12;"><strong>Pay on delivery.</strong> ${escapeHtml(cash)}</p>
            <p style="margin:0 0 6px;font-size:14px;font-weight:700;color:${GREEN};">Delivering to</p>
            <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:${TEXT};">${[address.fullName?.trim(), ...place].filter(Boolean).map((line) => escapeHtml(line!)).join('<br>')}</p>
            ${button}
            <p style="margin:0;font-size:14px;line-height:1.6;color:${MUTED};">You can follow every step of your order in My Orders on the GreenFarm website.</p>`,
    footer: `You received this email because an order was placed with the GreenFarm account for ${escapeHtml(to)}.`,
  });
  return { to, subject, text, html };
}

/** The order changes customers are emailed about (services/orderEmails.ts). */
export type OrderUpdate = 'confirmed' | 'rider-assigned' | 'no-rider' | 'on-the-way' | 'delivered' | 'delivery-failed'
  | 'refunded' | 'preorder-arrived' | 'preorder-new-date' | 'preorder-not-supplied' | 'cancelled-by-customer' | 'cancelled-by-vendor' | 'cancelled-by-greenfarm' | 'cancelled-automatically';

/** Details some updates name: the GreenFarm rider (rider-assigned), GreenFarm's note (no-rider), the customer's own rider (collected, on the receipt),
 * a pre-order's new expected date (preorder-new-date, with the seller's reason as the note) or why it wasn't supplied (note). */
export interface OrderUpdateDetails { rider?: string; transport?: string; note?: string; collector?: string; expected?: string; /** Riders take mobile money too. */ mobileMoney?: boolean; /** By a request the rider sends to the customer's phone (Paystack). */ momoRequest?: boolean;
  /** What a customer got back, in words (refunded). */ refund?: string; }

interface OrderUpdateEmail {
  to: string;
  name: string;
  number: string;
  update: OrderUpdate;
  total: number;
  /** The order's page on the storefront; null when the public address isn't usable (the email then has no button). */
  link: string | null;
  confirmWithinHours: number;
  details?: OrderUpdateDetails;
  /** Whether the customer may send their own rider (GreenFarm's own orders only, Phase 11). Defaults to true. */
  ownRider?: boolean;
}

/** How customers pay the rider: "in cash", or "in cash or by mobile money". */
const payWords = (mobileMoney = false) => (mobileMoney ? 'in cash or by mobile money' : 'in cash');
const NOT_CHARGED = 'You have not been charged anything: GreenFarm orders are paid when they are delivered.';

/** What each update says: the subject (after "Your GreenFarm order #N"), the heading, the paragraphs and the button. */
function updateWording(update: OrderUpdate, number: string, total: string, hours: number, details: OrderUpdateDetails = {}, ownRider = true) {
  switch (update) {
    case 'confirmed': return { subject: `Your GreenFarm order #${number} is confirmed`, heading: 'Your order is confirmed', button: 'Track your order',
      lines: [`Good news: we have confirmed your order #${number} and are getting your groceries ready.`, "We will email you again when it's on its way."] };
    case 'rider-assigned': return { subject: `A rider has been assigned to your GreenFarm order #${number}`, heading: 'A rider is assigned to your order', button: 'Track your order',
      lines: [`${details.rider || 'A GreenFarm rider'}${details.transport ? ` (${details.transport})` : ''} will deliver your order #${number}.`,
        "You can see the rider's details and call them from your order page. We will email you again when your order is on its way."] };
    case 'no-rider': return { subject: `Your GreenFarm order #${number} is waiting for a rider`, heading: 'Your order is waiting for a rider', button: 'Choose what to do',
      lines: [`We're sorry: no GreenFarm rider is free to deliver your order #${number} right now.`,
        ...(details.note ? [`A note from GreenFarm: ${details.note}`] : []),
        ownRider ? 'We will assign a rider as soon as one is free. If you would rather not wait, you can send your own rider to collect the order: choose this on your order page.'
          : 'We will assign a rider as soon as one is free, and they will collect your order from the seller and bring it to you.'] };
    case 'on-the-way': return { subject: `Your GreenFarm order #${number} is on its way`, heading: 'Your order is on its way', button: 'See your delivery code',
      lines: [`A GreenFarm rider has picked up your order #${number} and is on the way to you.`,
        `Please have ${total} ready, as you pay ${payWords(details.mobileMoney)} when it arrives. Check your items, give the rider your delivery code from your order page, then pay.${details.momoRequest ? ' For mobile money, the rider sends a request to your phone and you approve it with your PIN.' : ''}`] };
    case 'delivered': return { subject: `Your GreenFarm order #${number} was delivered`, heading: 'Your order was delivered', button: 'View your order',
      // Cash sends the payment receipt instead, so this is mobile money the office hasn't found yet.
      lines: [`Your order #${number} has been delivered. We are checking your mobile money payment of ${total}, and will email your receipt when it is confirmed.`,
        'Thank you for shopping with GreenFarm. We hope you enjoy your groceries.'] };
    case 'delivery-failed': return { subject: `We couldn't deliver your GreenFarm order #${number}`, heading: "We couldn't deliver your order", button: 'Track your order',
      lines: [`Our rider wasn't able to complete the delivery of your order #${number}.`, 'GreenFarm will arrange another delivery attempt, and you can follow it on your order page.'] };
    case 'refunded': return { subject: `Your refund for GreenFarm order #${number}`, heading: 'We sent you a refund', button: 'View your order',
      lines: [`You got ${details.refund ?? 'money'} back for your order #${number}.`, ...(details.note ? [`Reason: ${details.note}`] : []), 'If you did not receive it, please contact GreenFarm.'] };
    case 'preorder-arrived': return { subject: `Your GreenFarm pre-order #${number} has arrived`, heading: 'Your pre-order has arrived', button: 'Track your order',
      lines: [`Good news: the goods for your order #${number} have arrived, and we are getting them ready for delivery.`,
        `Please have ${total} ready, as you pay ${payWords(details.mobileMoney)} when it is delivered. We will email you again when it's on its way.`] };
    case 'preorder-new-date': return { subject: `New expected date for your GreenFarm pre-order #${number}`, heading: 'Your pre-order has a new expected date', button: 'View your pre-order',
      lines: [`Your pre-order #${number} is now expected ${details.expected ?? 'on another date'}. That date is an estimate.`, ...(details.note ? [`The seller says: ${details.note}`] : []),
        "Your price stays the same. If you'd rather not wait, you can cancel it free of charge on your order page."] };
    case 'preorder-not-supplied': return { subject: `Your GreenFarm pre-order #${number} was cancelled`, heading: 'Your pre-order was cancelled', button: 'View your order',
      lines: [`We're sorry: the seller cancelled your pre-order #${number}${details.note ? `: ${details.note}` : ''}.`, NOT_CHARGED] };
    case 'cancelled-by-customer': return { subject: `Your GreenFarm order #${number} was cancelled`, heading: 'Your order was cancelled', button: 'View your order',
      lines: [`As you asked, your order #${number} has been cancelled.`, NOT_CHARGED] };
    case 'cancelled-by-vendor': return { subject: `Your GreenFarm order #${number} was cancelled`, heading: 'Your order was cancelled', button: 'View your order',
      lines: [`The seller cancelled your order #${number} before dispatch.`, NOT_CHARGED] };
    case 'cancelled-by-greenfarm': return { subject: `Your GreenFarm order #${number} was cancelled`, heading: 'Your order was cancelled', button: 'View your order',
      lines: [`We're sorry: GreenFarm had to cancel your order #${number}${details.note ? ` because ${details.note}` : ''}.`, NOT_CHARGED] };
    case 'cancelled-automatically': return { subject: `Your GreenFarm order #${number} was cancelled`, heading: 'Your order was cancelled', button: 'View your order',
      lines: [`We're sorry: we weren't able to confirm your order #${number} within ${hours} hours, so it has been cancelled.`, NOT_CHARGED, 'You are welcome to place it again at any time.'] };
  }
}

/** A short email about a change to an order: confirmed, a rider assigned (or none free yet), on its way, delivered, a failed delivery, or cancelled. */
export function orderUpdateEmail({ to, name, number, update, total, link, confirmWithinHours, details, ownRider = true }: OrderUpdateEmail): EmailMessage {
  const greeting = name ? `Hi ${name},` : 'Hello,';
  const wording = updateWording(update, number, money(total), confirmWithinHours, details, ownRider);
  const text = [greeting, '', ...wording.lines.flatMap((line) => [line, '']), ...(link ? [`${wording.button}: ${link}`, ''] : []),
    'GreenFarm', 'Fresh groceries delivered across Ghana'].join('\n');
  const button = link ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;">
              <tr>
                <td align="center" bgcolor="${ORANGE}" style="border-radius:999px;">
                  <a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;">${wording.button}</a>
                </td>
              </tr>
            </table>` : '';
  const html = layout({
    subject: wording.subject,
    preview: wording.lines[0]!,
    content: `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${GREEN};">${wording.heading}</h1>
            <p style="margin:0 0 12px;font-size:16px;line-height:1.6;">${escapeHtml(greeting)}</p>
            ${wording.lines.map((line) => `<p style="margin:0 0 20px;font-size:16px;line-height:1.6;">${escapeHtml(line)}</p>`).join('\n            ')}
            ${button}`,
    footer: `You received this email about an order placed with the GreenFarm account for ${escapeHtml(to)}. To stop these updates, turn off Order updates in your account settings.`,
  });
  return { to, subject: wording.subject, text, html };
}

interface SignUpCodeEmail {
  to: string;
  /** The new customer's first name, for the greeting. */
  name: string;
  /** Six digits. */
  code: string;
  minutes: number;
}

/**
 * The code that confirms a new account's email address. The code leads the subject line, so it can be read from a
 * notification without opening the email.
 */
export function signUpCodeEmail({ to, name, code, minutes }: SignUpCodeEmail): EmailMessage {
  const greeting = name ? `Hi ${name},` : 'Hello,';
  const subject = `${code} is your GreenFarm code`;
  const text = [
    greeting,
    '',
    'Welcome to GreenFarm. Enter this code to confirm your email address and finish creating your account:',
    '',
    code,
    '',
    `The code expires in ${minutes} minutes.`,
    '',
    "If you didn't try to create a GreenFarm account, you can ignore this email. No account is created without this code.",
    '',
    'GreenFarm',
    'Fresh groceries delivered across Ghana',
  ].join('\n');

  const html = layout({
    subject,
    preview: `Your code to finish creating your GreenFarm account. It expires in ${minutes} minutes.`,
    content: `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${GREEN};">Confirm your email</h1>
            <p style="margin:0 0 12px;font-size:16px;line-height:1.6;">${escapeHtml(greeting)}</p>
            <p style="margin:0 0 24px;font-size:16px;line-height:1.6;">Welcome to GreenFarm. Enter this code to confirm your email address and finish creating your account.</p>
            <p style="margin:0 0 24px;padding:18px 16px;background:${CREAM};border:1px solid #ece2d3;border-radius:12px;text-align:center;font-family:'Courier New',Courier,monospace;font-size:34px;font-weight:700;letter-spacing:10px;color:${GREEN};">${code}</p>
            <p style="margin:0 0 24px;padding:12px 16px;background:#fff7ed;border-radius:10px;font-size:14px;line-height:1.5;color:#7c2d12;">The code expires in <strong>${minutes} minutes</strong>. Never share it with anyone.</p>
            <p style="margin:0;font-size:14px;line-height:1.6;color:${MUTED};">If you didn't try to create a GreenFarm account, you can ignore this email. No account is created without this code.</p>`,
    footer: `You received this email because someone started creating a GreenFarm account with ${escapeHtml(to)}.`,
  });
  return { to, subject, text, html };
}

/**
 * What happened to a seller application or business (Seller Center Phase C; seller onboarding redesign adds
 * "received" and "resubmitted" for the applicant's confirmation and "changes-requested" for corrections).
 */
export type SellerDecision = 'received' | 'resubmitted' | 'changes-requested' | 'approved' | 'rejected' | 'suspended' | 'reinstated';

interface SellerDecisionEmail {
  to: string;
  /** The owner's first name, for the greeting. */
  name: string;
  business: string;
  decision: SellerDecision;
  /** GreenFarm's note to the seller (required for a rejection, optional otherwise). */
  reason?: string | undefined;
  /** Seller Center page to open; null when the site address isn't usable (the email then has no button). */
  link: string | null;
  /** The application reference (GFS-…), shown in application emails. */
  reference?: string | undefined;
  /** For "changes-requested": the names of the sections to correct. */
  sections?: string[] | undefined;
}

function sellerWording(decision: SellerDecision, business: string, reference?: string) {
  const ref = reference ? ` (reference ${reference})` : '';
  switch (decision) {
    case 'received': return {
      subject: `We received your GreenFarm seller application${reference ? ` ${reference}` : ''}`, heading: 'Your application has been submitted',
      lines: [
        `Thank you for applying to become a GreenFarm seller. Your application for ${business}${ref} has been submitted successfully.`,
        'Our team will review your information and notify you once a decision has been made.',
        'You can sign out and check your application status at any time.',
      ],
      button: 'View application status',
    };
    case 'resubmitted': return {
      subject: `We received your updated GreenFarm seller application${reference ? ` ${reference}` : ''}`, heading: 'Your corrections have been submitted',
      lines: [`Thank you. Your updated application for ${business}${ref} is back with our team for review.`, 'We will notify you once a decision has been made.'],
      button: 'View application status',
    };
    case 'changes-requested': return {
      subject: `Action needed on your GreenFarm seller application${reference ? ` ${reference}` : ''}`, heading: 'Please update your application',
      lines: [`Our team has reviewed the application for ${business}${ref} and needs a few corrections before it can be approved.`, 'Your other information is saved. Update the sections listed, then review and resubmit your application.'],
      button: 'Update your application',
    };
    case 'approved': return {
      subject: 'Your GreenFarm Seller Application Has Been Approved', heading: 'Congratulations!',
      lines: [
        `Your GreenFarm seller application for ${business} has been successfully reviewed and approved.`,
        'You can now access your seller dashboard, list products, manage inventory, receive customer orders, and grow your business on the GreenFarm marketplace.',
        'Welcome to GreenFarm!',
      ],
      button: 'Access Seller Dashboard',
    };
    case 'rejected': return {
      subject: `Your GreenFarm seller application for ${business}`, heading: "Your application wasn't approved",
      lines: [`We've reviewed the application for ${business}${ref} and couldn't approve it this time.`, 'If you have questions about this decision, contact GreenFarm seller support.'],
      button: 'View application status',
    };
    case 'suspended': return {
      subject: `${business} is suspended on GreenFarm`, heading: 'Your business is suspended',
      lines: [`GreenFarm has suspended ${business}. Your listings are hidden and new orders are paused. GreenFarm will handle orders already in progress.`, 'You can still see your order history in Seller Center.'],
      button: 'Open Seller Center',
    };
    case 'reinstated': return {
      subject: `${business} is selling on GreenFarm again`, heading: 'Your business is reinstated',
      lines: [`${business} is no longer suspended. Your listings can appear to shoppers again.`],
      button: 'Open Seller Center',
    };
  }
}

/** The email to a seller's owner when GreenFarm approves, rejects, suspends or reinstates the business. */
export function sellerDecisionEmail({ to, name, business, decision, reason, link, reference, sections }: SellerDecisionEmail): EmailMessage {
  const greeting = name ? `Hi ${name},` : 'Hello,';
  const wording = sellerWording(decision, business, reference);
  const note = reason?.trim();
  const fix = sections?.length ? sections : [];
  const text = [
    greeting, '',
    wording.lines[0]!, '',
    ...(fix.length ? ['Sections to update:', ...fix.map((section) => `- ${section}`), ''] : []),
    ...(note ? [`Note from GreenFarm: ${note}`, ''] : []),
    ...wording.lines.slice(1).flatMap((line) => [line, '']),
    ...(link ? [`${wording.button}: ${link}`, ''] : []),
    'GreenFarm Seller Center',
  ].join('\n');
  const button = link ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;">
              <tr>
                <td align="center" bgcolor="${ORANGE}" style="border-radius:999px;">
                  <a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;">${wording.button}</a>
                </td>
              </tr>
            </table>` : '';
  const html = layout({
    subject: wording.subject,
    preview: wording.lines[0]!,
    content: `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${GREEN};">${escapeHtml(wording.heading)}</h1>
            <p style="margin:0 0 12px;font-size:16px;line-height:1.6;">${escapeHtml(greeting)}</p>
            <p style="margin:0 0 20px;font-size:16px;line-height:1.6;">${escapeHtml(wording.lines[0]!)}</p>
            ${fix.length ? `<p style="margin:0 0 8px;font-size:16px;line-height:1.6;"><strong>Sections to update:</strong></p><ul style="margin:0 0 20px;padding-left:20px;font-size:16px;line-height:1.6;">${fix.map((section) => `<li>${escapeHtml(section)}</li>`).join('')}</ul>` : ''}
            ${note ? `<p style="margin:0 0 20px;padding:14px 16px;background:${CREAM};border:1px solid #ece2d3;border-radius:12px;font-size:15px;line-height:1.6;"><strong>Note from GreenFarm:</strong> ${escapeHtml(note)}</p>` : ''}
            ${wording.lines.slice(1).map((line) => `<p style="margin:0 0 20px;font-size:16px;line-height:1.6;">${escapeHtml(line)}</p>`).join('\n            ')}
            ${button}`,
    footer: `You received this email because ${escapeHtml(to)} applied to sell or owns a business on GreenFarm Seller Center.`,
  });
  return { to, subject: wording.subject, text, html };
}

interface SellerMoneyEmail { to: string; name: string; business: string; heading: string; lines: string[]; link: string | null }

/** To a seller's owner about GreenFarm's percentage, a payment to them, a refund, or their team (services/sellerNotices.ts). */
export function sellerMoneyEmail({ to, name, business, heading, lines, link }: SellerMoneyEmail): EmailMessage {
  const greeting = name ? `Hi ${name},` : 'Hello,';
  const subject = `${heading}: ${business}`;
  const text = [greeting, '', ...lines.flatMap((line) => [line, '']), ...(link ? [`Open Seller Center: ${link}`, ''] : []), 'GreenFarm Seller Center'].join('\n');
  const button = link ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;">
              <tr>
                <td align="center" bgcolor="${ORANGE}" style="border-radius:999px;">
                  <a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;">Open Seller Center</a>
                </td>
              </tr>
            </table>` : '';
  const html = layout({
    subject, preview: lines[0] ?? heading,
    content: `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${GREEN};">${escapeHtml(heading)}</h1>
            <p style="margin:0 0 12px;font-size:16px;line-height:1.6;">${escapeHtml(greeting)}</p>
            ${lines.map((line) => `<p style="margin:0 0 20px;font-size:16px;line-height:1.6;">${escapeHtml(line)}</p>`).join('\n            ')}
            ${button}`,
    footer: `You received this email because ${escapeHtml(to)} owns ${escapeHtml(business)} on GreenFarm Seller Center.`,
  });
  return { to, subject, text, html };
}

type EmailLink = { label: string; link: string | null };
/** `second`: a plain link under the button, for a less important step. */
interface BrandEmail { to: string; name: string; subject: string; lines: string[]; button?: EmailLink; second?: EmailLink }

/** To a brand about its advert: approved and to be paid, sent back, paid, live, about to end, or ended (services/brandEmails.ts). */
export function brandEmail({ to, name, subject, lines, button, second }: BrandEmail): EmailMessage {
  const greeting = name ? `Hi ${name},` : 'Hello,', link = button?.link;
  const text = [greeting, '', ...lines.flatMap((line) => [line, '']), ...(link ? [`${button.label}: ${link}`, ''] : []), ...(second?.link ? [`${second.label}: ${second.link}`, ''] : []), 'GreenFarm'].join('\n');
  const html = layout({
    subject, preview: lines[0] ?? subject,
    content: `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${GREEN};">${escapeHtml(subject)}</h1>
            <p style="margin:0 0 12px;font-size:16px;line-height:1.6;">${escapeHtml(greeting)}</p>
            ${lines.map((line) => `<p style="margin:0 0 20px;font-size:16px;line-height:1.6;">${escapeHtml(line)}</p>`).join('\n            ')}
            ${link ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">
              <tr>
                <td align="center" bgcolor="${ORANGE}" style="border-radius:999px;">
                  <a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;">${escapeHtml(button.label)}</a>
                </td>
              </tr>
            </table>
            <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:${MUTED};">If the button doesn't work, copy this link into your browser:</p>
            <p style="margin:0;font-size:13px;line-height:1.5;word-break:break-all;"><a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" style="color:${LEAF};">${escapeHtml(link)}</a></p>` : ''}
            ${second?.link ? `<p style="margin:20px 0 0;font-size:16px;line-height:1.6;"><a href="${escapeHtml(second.link)}" target="_blank" rel="noopener noreferrer" style="color:${LEAF};font-weight:700;">${escapeHtml(second.label)}</a></p>` : ''}`,
    footer: `You received this email because ${escapeHtml(to)} asked to advertise on GreenFarm.`,
  });
  return { to, subject, text, html };
}

interface FinanceSummaryEmail { to: string; period: string; payouts: string[]; refunds: string[]; waiting: { payouts: number; refunds: number } }

/**
 * The Super Admin's weekly money summary (services/financeSummary.ts, security audit GF-05): every payment to a seller
 * and every refund of last week, with who started, approved and finished each. Lines hold staff emails and seller
 * names, so every one is escaped. No link: the dashboard's address stays out of email.
 */
export function financeSummaryEmail({ to, period, payouts, refunds, waiting }: FinanceSummaryEmail): EmailMessage {
  const subject = `GreenFarm weekly money summary: ${period}`;
  const waits = waiting.payouts + waiting.refunds;
  const intro = waits
    ? `Waiting for approval now: ${waiting.payouts} ${waiting.payouts === 1 ? 'payment' : 'payments'} to sellers and ${waiting.refunds} refund ${waiting.refunds === 1 ? 'charge' : 'charges'}. Open Pay Sellers and Refunds in your dashboard to approve them.`
    : 'Nothing waits for approval now.';
  const sections: [string, string[], string][] = [
    ['Payments to sellers', payouts, 'No payments to sellers last week.'], ['Refunds', refunds, 'No refunds last week.'],
  ];
  const text = [subject, '', intro, '', ...sections.flatMap(([title, rows, none]) => [title, ...(rows.length ? rows.map((row) => `- ${row}`) : [none]), '']),
    'Anything you did not expect? Check it in the audit log, and ask the person named.', '', 'GreenFarm'].join('\n');
  const html = layout({
    subject, preview: intro,
    content: `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${GREEN};">Weekly money summary</h1>
            <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:${MUTED};">${escapeHtml(period)}</p>
            <p style="margin:0 0 20px;font-size:16px;line-height:1.6;font-weight:700;">${escapeHtml(intro)}</p>
            ${sections.map(([title, rows, none]) => `<h2 style="margin:0 0 8px;font-size:17px;line-height:1.4;color:${GREEN};">${escapeHtml(title)}</h2>
            ${rows.length ? `<ul style="margin:0 0 20px;padding-left:20px;font-size:14px;line-height:1.6;">${rows.map((row) => `<li style="margin:0 0 6px;">${escapeHtml(row)}</li>`).join('')}</ul>` : `<p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:${MUTED};">${escapeHtml(none)}</p>`}`).join('\n            ')}
            <p style="margin:0;font-size:14px;line-height:1.6;color:${MUTED};">Anything you did not expect? Check it in the audit log, and ask the person named.</p>`,
    footer: `You received this email because ${escapeHtml(to)} is GreenFarm's Super Admin.`,
  });
  return { to, subject, text, html };
}

interface SellerEmailCodeEmail { to: string; name: string; code: string; minutes: number }

/**
 * The code that confirms an existing account's email address before it can apply to sell (seller onboarding
 * redesign, account step). Accounts created with an emailed sign-up code never need it.
 */
export function sellerEmailCodeEmail({ to, name, code, minutes }: SellerEmailCodeEmail): EmailMessage {
  const greeting = name ? `Hi ${name},` : 'Hello,';
  const subject = `${code} is your GreenFarm seller verification code`;
  const text = [
    greeting, '',
    'Enter this code in your GreenFarm seller application to confirm your email address:', '',
    code, '',
    `The code expires in ${minutes} minutes.`, '',
    "If you didn't start a seller application, you can ignore this email.", '',
    'GreenFarm Seller Center',
  ].join('\n');
  const html = layout({
    subject,
    preview: `Your code to confirm your email for your GreenFarm seller application. It expires in ${minutes} minutes.`,
    content: `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${GREEN};">Confirm your email</h1>
            <p style="margin:0 0 12px;font-size:16px;line-height:1.6;">${escapeHtml(greeting)}</p>
            <p style="margin:0 0 24px;font-size:16px;line-height:1.6;">Enter this code in your GreenFarm seller application to confirm your email address.</p>
            <p style="margin:0 0 24px;padding:18px 16px;background:${CREAM};border:1px solid #ece2d3;border-radius:12px;text-align:center;font-family:'Courier New',Courier,monospace;font-size:34px;font-weight:700;letter-spacing:10px;color:${GREEN};">${code}</p>
            <p style="margin:0 0 24px;padding:12px 16px;background:#fff7ed;border-radius:10px;font-size:14px;line-height:1.5;color:#7c2d12;">The code expires in <strong>${minutes} minutes</strong>. Never share it with anyone.</p>
            <p style="margin:0;font-size:14px;line-height:1.6;color:${MUTED};">If you didn't start a seller application, you can ignore this email.</p>`,
    footer: `You received this email because a GreenFarm seller application was started with ${escapeHtml(to)}.`,
  });
  return { to, subject, text, html };
}

interface TwoStepResetEmail { to: string; account: string; link: string | null }

/**
 * To the owner when an administrator's second sign-in step was switched off by a change to the server's sign-in settings
 * (services/twoStep.ts staleTwoStepNoticed): the way back in after losing the phone, so a change they didn't make is noticed.
 */
export function twoStepResetEmail({ to, account, link }: TwoStepResetEmail): EmailMessage {
  const subject = 'The second sign-in step was switched off';
  const lines = [
    `The second sign-in step of ${account} was switched off when it signed in, because GreenFarm's sign-in settings on the server were changed.`,
    'That is the way back in after losing the phone. Turn the step on again in Settings, Security, before working in the dashboard.',
    "If you didn't change the settings, change the admin password on the server now and sign out every device.",
  ];
  const text = ['Hello,', '', ...lines.flatMap((line) => [line, '']), ...(link ? [`Security settings: ${link}`, ''] : []), 'GreenFarm'].join('\n');
  const html = layout({
    subject, preview: lines[0]!,
    content: `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${GREEN};">${escapeHtml(subject)}</h1>
            ${lines.map((line) => `<p style="margin:0 0 20px;font-size:16px;line-height:1.6;">${escapeHtml(line)}</p>`).join('\n            ')}
            ${link ? `<p style="margin:0;font-size:16px;line-height:1.6;"><a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" style="color:${LEAF};font-weight:700;">Open Security settings</a></p>` : ''}`,
    footer: `You received this email because ${escapeHtml(to)} is GreenFarm's owner account.`,
  });
  return { to, subject, text, html };
}
