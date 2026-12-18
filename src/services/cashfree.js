const crypto = require('crypto');
const config = require('../config');
const { HttpError } = require('../middleware/error');

const API_VERSION = '2023-08-01';
const isProd = () => config.cashfree.env === 'production';
const apiBase = () => (isProd() ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg');
const headers = () => ({
  'Content-Type': 'application/json',
  'x-api-version': API_VERSION,
  'x-client-id': config.cashfree.appId,
  'x-client-secret': config.cashfree.secretKey,
});

function assertConfigured() {
  if (!config.cashfree.appId || !config.cashfree.secretKey) throw new HttpError(503, 'Payments are not configured yet (Cashfree keys missing on the server)');
}

/** Creates a Cashfree order (server to server). The secret key never leaves the server. */
async function createOrder({ orderId, amount, user, phone }) {
  assertConfigured();
  const body = {
    order_id: orderId,
    order_amount: Number(amount),
    order_currency: 'INR',
    customer_details: {
      customer_id: String(user.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 50) || 'user',
      customer_name: String(user.name || 'User').replace(/[^a-zA-Z0-9 ]/g, '').trim().slice(0, 100) || 'User',
      customer_email: user.email,
      customer_phone: phone || config.cashfree.defaultPhone,
    },
    order_meta: { return_url: `${config.publicApiUrl}/cashfree/return?order_id={order_id}`, ...(config.publicApiUrl.startsWith('https://') ? { notify_url: `${config.publicApiUrl}/cashfree/webhook` } : {}) },
    order_note: 'Study Shield PRO',
  };
  const r = await fetch(`${apiBase()}/orders`, { method: 'POST', headers: headers(), body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.payment_session_id) {
    console.error('Cashfree create order failed', r.status, j);
    throw new HttpError(502, j.message || 'Could not start the payment. Try again.');
  }
  return { paymentSessionId: j.payment_session_id, cfOrderId: j.cf_order_id ? String(j.cf_order_id) : '' };
}

/** Asks Cashfree directly whether the order is paid. Returns null when Cashfree does not know the order. */
async function verifyOrder(orderId) {
  assertConfigured();
  const r = await fetch(`${apiBase()}/orders/${encodeURIComponent(orderId)}`, { headers: headers() });
  if (!r.ok) return null;
  const o = await r.json();
  const out = { status: o.order_status, amount: parseFloat(o.order_amount), cfPaymentId: '' };
  if (out.status === 'PAID') {
    try {
      const pr = await fetch(`${apiBase()}/orders/${encodeURIComponent(orderId)}/payments`, { headers: headers() });
      const list = pr.ok ? await pr.json() : [];
      const ok = Array.isArray(list) ? list.find((p) => p.payment_status === 'SUCCESS') : null;
      if (ok && ok.cf_payment_id) out.cfPaymentId = String(ok.cf_payment_id);
    } catch (_) { /* payment id is only for records */ }
  }
  return out;
}

/** Page the app's WebView opens: loads Cashfree's checkout for one payment session. Served from OUR domain (whitelist it in the Cashfree dashboard). */
function checkoutPage(req, res) {
  const session = String(req.query.session || '');
  if (!/^[A-Za-z0-9_=+.-]{10,500}$/.test(session)) return res.status(400).send('Invalid payment session');
  const mode = isProd() ? 'production' : 'sandbox';
  // helmet's default CSP blocks the Cashfree script; relax it for this one page only
  res.setHeader('Content-Security-Policy', "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'");
  res.type('html').send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Study Shield PRO</title><script src="https://sdk.cashfree.com/js/v3/cashfree.js"></script></head>
<body style="margin:0;background:#0b0b0c;color:#ddd;font-family:sans-serif;text-align:center;padding-top:40vh"><p>Opening secure payment...</p>
<script>var cf = Cashfree({ mode: "${mode}" }); cf.checkout({ paymentSessionId: "${session}", redirectTarget: "_self" });</script></body></html>`);
}

/** Cashfree webhook signature = base64( HMAC-SHA256( secretKey, timestamp + rawBody ) ). */
function verifyWebhookSignature(rawBody, signature, timestamp) {
  if (!config.cashfree.secretKey || !rawBody || !signature || !timestamp) return false;
  const expected = crypto.createHmac('sha256', config.cashfree.secretKey).update(String(timestamp) + rawBody.toString('utf8')).digest('base64');
  const a = Buffer.from(expected), b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { createOrder, verifyOrder, checkoutPage, verifyWebhookSignature };
