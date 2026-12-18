const { z } = require('zod');
const prisma = require('../db');
const { HttpError, asyncHandler } = require('../middleware/error');
const { isPro } = require('../services/stats');

const DAY = 86400000;

const applySchema = z.object({ code: z.string().trim().min(3).max(40) });

const normalize = (c) => String(c).toUpperCase().replace(/\s+/g, '');

/** The user types a code in the app. The server checks it and turns PRO on. Nothing is trusted from the app. */
const apply = asyncHandler(async (req, res) => {
  const userId = req.userId;
  const code = normalize(req.body.code);
  const c = await prisma.redeemCode.findUnique({ where: { code } });
  if (!c) throw new HttpError(404, 'Invalid code');
  if (!c.active) throw new HttpError(410, 'This code is no longer active');
  if (c.expiresAt && c.expiresAt < new Date()) throw new HttpError(410, 'This code has expired');
  // the user's own earlier use is reported first (it is the more useful message when the code is also full)
  const already = await prisma.redeemUse.findUnique({ where: { codeId_userId: { codeId: c.id, userId } } });
  if (already) throw new HttpError(409, 'You have already used this code');
  if (c.usedCount >= c.maxUses) throw new HttpError(410, 'This code has been used by the maximum number of users');

  const existing = await prisma.subscription.findUnique({ where: { userId } });
  const now = new Date();
  const live = !!existing && (existing.status === 'active' || existing.status === 'cancelled');
  if (live && existing.expiry === null) throw new HttpError(409, 'You already have lifetime PRO');

  // 1) write the use (the unique index stops the same user using one code twice, even with two taps)
  try {
    await prisma.redeemUse.create({ data: { codeId: c.id, userId } });
  } catch (e) {
    if (e.code === 'P2002') throw new HttpError(409, 'You have already used this code');
    throw e;
  }
  // 2) take one seat, atomically. If the code just filled up, undo step 1.
  const taken = await prisma.redeemCode.updateMany({ where: { id: c.id, active: true, usedCount: { lt: c.maxUses } }, data: { usedCount: { increment: 1 } } });
  if (taken.count === 0) {
    await prisma.redeemUse.deleteMany({ where: { codeId: c.id, userId } });
    throw new HttpError(410, 'This code has been used by the maximum number of users');
  }

  // 3) PRO on. If the user is already PRO, the days are added after the current end date.
  const base = live && existing.expiry && existing.expiry > now ? existing.expiry : now;
  const expiry = new Date(base.getTime() + c.days * DAY);
  await prisma.subscription.upsert({
    where: { userId },
    update: { plan: 'redeem', status: 'active', expiry, paymentId: `redeem_${c.code}`, autoPay: false, cancelledAt: null },
    create: { userId, plan: 'redeem', status: 'active', expiry, paymentId: `redeem_${c.code}`, autoPay: false },
  });
  res.json({ success: true, days: c.days, isPro: await isPro(userId), plan: 'redeem', expiry, autoPay: false, cancelAnytime: true, status: 'active' });
});

module.exports = { apply, applySchema };
