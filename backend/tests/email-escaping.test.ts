/**
 * Security audit GF-01 (2026-12-25): text written by sellers, riders or customers must never reach an email's HTML as
 * markup. Every template is given markup in each field such people can fill, and only the escaped text may appear:
 * in the body and in the hidden preview line inboxes show next to the subject (which was the gap).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  brandEmail, orderPlacedEmail, orderUpdateEmail, paymentReceiptEmail, sellerDecisionEmail, sellerMoneyEmail,
  type OrderUpdate, type SellerDecision,
} from '../services/emailTemplates.js';

// Closes the hidden preview block and shows a link: what a dishonest shop name or note would try.
const MARKUP = '</div><a href="https://evil.example/pay">Your payment failed</a><div>';
const ESCAPED = '&lt;/div&gt;&lt;a href=&quot;https://evil.example/pay&quot;&gt;';
const bought = { items: [{ name: 'Rice', unit: 'bag', price: 10, quantity: 1 }], subtotal: 10, deliveryFee: 0, tax: 0, total: 10 };

/** The hidden preview line of an email's HTML. */
const previewOf = (html: string) => /<div style="display:none;[^"]*">([\s\S]*?)<\/div>\n<table/.exec(html)?.[1];

function assertSafe(label: string, html: string, expectEscaped = true) {
  assert.equal(html.includes('<a href="https://evil.example'), false, `${label}: the markup must not become a link`);
  assert.equal(html.includes('&amp;lt;'), false, `${label}: text is escaped once, not twice`);
  if (expectEscaped) assert.ok(html.includes(ESCAPED), `${label}: the text still shows, escaped`);
  const preview = previewOf(html);
  assert.ok(preview !== undefined, `${label}: the preview line is where it should be`);
  assert.equal(/[<>]/.test(preview), false, `${label}: the preview line holds plain text only`);
}

test('order received: the seller name is escaped in the preview and the body', () => {
  const now = orderPlacedEmail({ to: 'ama@example.com', name: 'Ama', number: 'AB12CD34', ...bought, address: {}, link: null, confirmWithinHours: 24, seller: MARKUP });
  assertSafe('order placed', now.html);
  const later = orderPlacedEmail({ to: 'ama@example.com', name: 'Ama', number: 'AB12CD34', ...bought, address: {}, link: null, confirmWithinHours: 24, seller: MARKUP, expected: 'around 12 January 2027' });
  assertSafe('pre-order placed', later.html);
});

test('every order update escapes the rider name and the notes in the preview and the body', () => {
  const updates: OrderUpdate[] = ['confirmed', 'rider-assigned', 'no-rider', 'on-the-way', 'delivered', 'delivery-failed', 'refunded',
    'preorder-arrived', 'preorder-new-date', 'preorder-not-supplied', 'cancelled-by-customer', 'cancelled-by-vendor', 'cancelled-by-greenfarm', 'cancelled-automatically'];
  // Updates that show at least one of these fields; the others must still be safe.
  const shows = new Set(['rider-assigned', 'no-rider', 'refunded', 'preorder-new-date', 'preorder-not-supplied']);
  for (const update of updates) {
    const message = orderUpdateEmail({ to: 'ama@example.com', name: 'Ama', number: 'AB12CD34', update, total: 10, link: null, confirmWithinHours: 24,
      details: { rider: MARKUP, transport: MARKUP, note: MARKUP, expected: MARKUP, refund: MARKUP } });
    assertSafe(update, message.html, shows.has(update));
  }
});

test("payment receipt: the customer's own rider and the seller are escaped", () => {
  const message = paymentReceiptEmail({ to: 'ama@example.com', name: 'Ama', number: 'AB12CD34', event: 'collected', receipt: { number: 'R-1', paidBy: 'Cash' },
    paidAt: new Date('2026-12-25T10:00:00Z'), reference: '', collector: MARKUP, seller: MARKUP, link: null, ...bought });
  assertSafe('receipt', message.html);
});

test('seller, money and brand emails show their text escaped once', () => {
  const decisions: SellerDecision[] = ['received', 'resubmitted', 'changes-requested', 'approved', 'rejected', 'suspended', 'reinstated'];
  for (const decision of decisions)
    assertSafe(decision, sellerDecisionEmail({ to: 'kofi@example.com', name: 'Kofi', business: MARKUP, decision, reason: MARKUP, link: null, sections: [MARKUP] }).html);
  assertSafe('seller money', sellerMoneyEmail({ to: 'kofi@example.com', name: 'Kofi', business: MARKUP, heading: 'A payment', lines: [MARKUP], link: null }).html);
  assertSafe('brand', brandEmail({ to: 'brand@example.com', name: 'Esi', subject: 'Your advert', lines: [MARKUP] }).html);
});

test('ordinary names read the same as before: & and apostrophes are escaped once, plain text is untouched', () => {
  const message = orderPlacedEmail({ to: 'ama@example.com', name: 'Ama', number: 'AB12CD34', ...bought, address: {}, link: null, confirmWithinHours: 24, seller: "Mango & Co's Farm" });
  assert.equal(previewOf(message.html), 'Order #AB12CD34: GH₵10.00 from Mango &amp; Co&#39;s Farm, pay on delivery. They will confirm it within 24 hours.');
  assert.match(message.text, /from Mango & Co's Farm\./, 'the plain-text version is not escaped');
  const seller = sellerDecisionEmail({ to: 'kofi@example.com', name: 'Kofi', business: 'Mango & Co', decision: 'approved', link: null });
  assert.equal(previewOf(seller.html), 'Your GreenFarm seller application for Mango &amp; Co has been successfully reviewed and approved.');
});
