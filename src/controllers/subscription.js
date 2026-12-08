const crypto = require('crypto');
const { z } = require('zod');
const prisma = require('../db');
const config = require('../config');
const { HttpError, asyncHandler } = require('../middleware/error');
const { verifyTxn, buildRequest } = require('../services/payu');
const { isPro } = require('../services/stats');

const orderSchema = z.object({
  plan: z.enum(['pro_1month', 'monthly', 'yearly', 'lifetime']),
  gateway: z.enum(['payu', 'play']).optional().default('payu'),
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
  if (gateway === 'payu' && !phone) throw new HttpError(400, 'phone: valid 10-digit mobile number required for PayU');
  const user = await prisma.user.findUnique({ where: { id: req.userId } });
  const amount = config.plans[plan].amount;
  const txnid = 'SS' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
  const orderId = 'order_' + crypto.randomBytes(8).toString('hex');
  await prisma.payment.create({ data: { userId: req.userId, orderId, txnid, plan, amount, gateway, status: 'pending' } });
  const out = { orderId, txnid, amount, plan, productinfo: `Study Lock ${plan}`, currency: 'INR', autoPay: false };
  if (gateway === 'payu') out.payu = buildRequest({ txnid, amount, productinfo: out.productinfo, name: user.name, email: user.email, phone, orderId });
  res.status(201).json(out);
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
    const t = await verifyTxn(pay.txnid);
    ok = !!t && t.status === 'success' && Math.round(t.amount) === pay.amount;
    pay.gateway = 'payu';
    if (t && t.mihpayid) pay.gatewayPaymentId = String(t.mihpayid);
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

  const plan = config.plans[pay.plan];
  const existing = await prisma.subscription.findUnique({ where: { userId: req.userId } });
  const base = existing && existing.expiry && existing.expiry > new Date() ? existing.expiry : new Date();
  const expiry = plan.days ? new Date(base.getTime() + plan.days * 86400000) : null;
  await prisma.subscription.upsert({ where: { userId: req.userId }, update: { plan: pay.plan, status: 'active', expiry, paymentId, autoPay: false, cancelledAt: null }, create: { userId: req.userId, plan: pay.plan, status: 'active', expiry, paymentId, autoPay: false } });
  await prisma.payment.update({ where: { id: pay.id }, data: { status: 'success', gateway: pay.gateway, gatewayPaymentId: pay.gatewayPaymentId || paymentId } });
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

module.exports = { cancel, createOrder, verify, status, orderSchema, verifySchema };
