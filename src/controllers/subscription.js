const crypto = require('crypto');
const { z } = require('zod');
const prisma = require('../db');
const config = require('../config');
const { HttpError, asyncHandler } = require('../middleware/error');
const cashfree = require('../services/cashfree');
const { isPro } = require('../services/stats');

const orderSchema = z.object({
  plan: z.enum(['pro_1month', 'monthly', 'yearly', 'lifetime']),
  gateway: z.enum(['cashfree', 'play']).optional().default('cashfree'),
  phone: z.string().regex(/^[6-9]\d{9}$/, 'valid 10-digit mobile number').optional(),
});
const verifySchema = z.object({ paymentId: z.string().min(1).max(200), orderId: z.string().min(1).max(100), signature: z.string().max(5000).optional().default(''), plan: z.string().optional() });

async function statusOf(userId) {
  const s = await prisma.subscription.findUnique({ where: { userId } });
  const pro = await isPro(userId);
  return { isPro: pro, plan: s ? s.plan : null, expiry: s ? s.expiry : null, autoPay: false, cancelAnytime: true, status: s ? s.status : null };
}

const createOrder = asyncHandler(async (req, res) => {
  const { plan, gateway, phone } = req.body;
  const user = await prisma.user.findUnique({ where: { id: req.userId } });
  const amount = config.plans[plan].amount;
  const txnid = 'SS' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
  const orderId = 'order_' + crypto.randomBytes(8).toString('hex');
  const out = { orderId, txnid, amount, plan, productinfo: `Study Shield ${plan}`, currency: 'INR', autoPay: false };
  let cfOrderId = '';
  if (gateway === 'cashfree') {
    // txnid is used as the Cashfree order id
    const cf = await cashfree.createOrder({ orderId: txnid, amount, user, phone: phone || config.cashfree.defaultPhone });
    cfOrderId = cf.cfOrderId;
    out.cashfree = {
      paymentSessionId: cf.paymentSessionId,
      mode: config.cashfree.env,
      checkoutUrl: `${config.publicApiUrl}/cashfree/checkout?session=${encodeURIComponent(cf.paymentSessionId)}`,
      returnUrl: `${config.publicApiUrl}/cashfree/return`,
    };
  }
  await prisma.payment.create({ data: { userId: req.userId, orderId, txnid, plan, amount, gateway, status: 'pending', ...(cfOrderId ? { gatewayPaymentId: cfOrderId } : {}) } });
  res.status(201).json(out);
});

/** Turns PRO on for a paid order. Safe to call twice (the app and the webhook can both arrive). */
async function activate(pay, paymentId) {
  if (pay.status === 'success') return;
  const plan = config.plans[pay.plan];
  const existing = await prisma.subscription.findUnique({ where: { userId: pay.userId } });
  const base = existing && existing.expiry && existing.expiry > new Date() ? existing.expiry : new Date();
  const expiry = plan.days ? new Date(base.getTime() + plan.days * 86400000) : null;
  await prisma.subscription.upsert({ where: { userId: pay.userId }, update: { plan: pay.plan, status: 'active', expiry, paymentId, autoPay: false, cancelledAt: null }, create: { userId: pay.userId, plan: pay.plan, status: 'active', expiry, paymentId, autoPay: false } });
  await prisma.payment.update({ where: { id: pay.id }, data: { status: 'success', gateway: pay.gateway, gatewayPaymentId: pay.gatewayPaymentId || paymentId } });
}

/** Cashfree calls this by itself after a payment, so PRO turns on even if the user closed the app. We never trust the body: the order is checked with Cashfree again. */
const webhook = asyncHandler(async (req, res) => {
  const ok = cashfree.verifyWebhookSignature(req.rawBody, req.get('x-webhook-signature'), req.get('x-webhook-timestamp'));
  if (!ok) return res.status(401).json({ message: 'Bad signature' });
  const orderId = req.body && req.body.data && req.body.data.order && req.body.data.order.order_id;
  if (orderId) {
    const pay = await prisma.payment.findFirst({ where: { txnid: String(orderId) } });
    if (pay && pay.status !== 'success') {
      const t = await cashfree.verifyOrder(pay.txnid);
      if (t && t.status === 'PAID' && Math.abs(Number(t.amount) - pay.amount) < 0.01) {
        pay.gateway = 'cashfree';
        if (t.cfPaymentId) pay.gatewayPaymentId = t.cfPaymentId;
        await activate(pay, pay.txnid);
      }
    }
  }
  res.json({ received: true });
});

const verify = asyncHandler(async (req, res) => {
  const { paymentId, orderId, signature } = req.body;
  const pay = await prisma.payment.findFirst({ where: { orderId, userId: req.userId } });
  if (!pay) throw new HttpError(404, 'Order not found');
  if (pay.status === 'success') return res.json({ success: true, ...(await statusOf(req.userId)) });

  let ok = false;
  if (paymentId.startsWith('mock_') || signature === 'mock_signature') {
    ok = config.mockPayments; // DEV only
    if (!ok) throw new HttpError(400, 'Mock payments are disabled');
    pay.gateway = 'mock';
  } else if (paymentId === pay.txnid) {
    const t = await cashfree.verifyOrder(pay.txnid);
    ok = !!t && t.status === 'PAID' && Math.abs(Number(t.amount) - pay.amount) < 0.01;
    pay.gateway = 'cashfree';
    if (t && t.cfPaymentId) pay.gatewayPaymentId = t.cfPaymentId;
  } else {
    // Google Play purchase: server-side verification needs Play Developer API credentials (not bundled).
    if (!config.allowUnverifiedPlay) throw new HttpError(501, 'Play Billing server verification not configured');
    ok = true;
    pay.gateway = 'play';
    pay.gatewayPaymentId = paymentId;
  }
  if (!ok) {
    await prisma.payment.update({ where: { id: pay.id }, data: { status: 'failed' } });
    throw new HttpError(402, 'Payment verification failed');
  }

  await activate(pay, paymentId);
  res.json({ success: true, ...(await statusOf(req.userId)) });
});

const status = asyncHandler(async (req, res) => res.json(await statusOf(req.userId)));

// No auto-pay exists, so nothing renews. Cancel just marks it; PRO stays until the paid period ends.
const cancel = asyncHandler(async (req, res) => {
  const s = await prisma.subscription.findUnique({ where: { userId: req.userId } });
  if (!s) throw new HttpError(404, 'No subscription');
  await prisma.subscription.update({ where: { userId: req.userId }, data: { status: 'cancelled', autoPay: false, cancelledAt: new Date() } });
  res.json({ success: true, ...(await statusOf(req.userId)) });
});

module.exports = { cancel, createOrder, verify, status, webhook, orderSchema, verifySchema };
