const crypto = require('crypto');
const { z } = require('zod');
const prisma = require('../db');
const { HttpError, asyncHandler } = require('../middleware/error');

const proNow = (s) => !!s && (s.status === 'active' || s.status === 'cancelled') && (!s.expiry || s.expiry > new Date());

// ---------- overview ----------
const overview = asyncHandler(async (req, res) => {
  const [users, suspended, codes, subs] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { suspended: true } }),
    prisma.redeemCode.count(),
    prisma.subscription.findMany({ select: { status: true, expiry: true } }),
  ]);
  res.json({ users, suspended, codes, proUsers: subs.filter(proNow).length });
});

// ---------- users ----------
const usersQuery = z.object({ q: z.string().trim().max(100).optional().default(''), skip: z.coerce.number().int().min(0).optional().default(0), take: z.coerce.number().int().min(1).max(100).optional().default(30), filter: z.enum(['all', 'suspended']).optional().default('all') });

const listUsers = asyncHandler(async (req, res) => {
  const { q, skip, take, filter } = req.query;
  const where = {
    ...(filter === 'suspended' ? { suspended: true } : {}),
    ...(q ? { OR: [{ email: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }] } : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take, include: { subscription: true } }),
  ]);
  res.json({
    total,
    users: rows.map((u) => ({
      id: u.id, name: u.name, email: u.email, createdAt: u.createdAt,
      guest: u.email.endsWith('@guest.studylock.app'),
      suspended: u.suspended === true, suspendedReason: u.suspendedReason || '', suspendedAt: u.suspendedAt,
      isPro: proNow(u.subscription), plan: u.subscription ? u.subscription.plan : null, expiry: u.subscription ? u.subscription.expiry : null,
    })),
  });
});

const suspendSchema = z.object({ suspended: z.boolean(), reason: z.string().trim().max(200).optional().default('') });
const suspend = asyncHandler(async (req, res) => {
  const { suspended, reason } = req.body;
  const u = await prisma.user.update({
    where: { id: req.params.id },
    data: suspended ? { suspended: true, suspendedReason: reason, suspendedAt: new Date() } : { suspended: false, suspendedReason: null, suspendedAt: null },
  });
  res.json({ success: true, id: u.id, suspended: u.suspended === true });
});

// Permanent: the user and everything of theirs (sessions, settings, subscription, payments, rooms, redeem uses...) is deleted from the database.
const removeUser = asyncHandler(async (req, res) => {
  await prisma.user.delete({ where: { id: req.params.id } });
  res.json({ success: true });
});

// ---------- redeem codes ----------
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I, easier to type
const randomCode = (n = 8) => Array.from(crypto.randomBytes(n), (b) => ALPHABET[b % ALPHABET.length]).join('');

const createSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,40}$/, 'Code: 3-40 letters, numbers, - or _').optional().or(z.literal('').transform(() => undefined)),
  days: z.coerce.number().int().min(1).max(3650),
  maxUses: z.coerce.number().int().min(1).max(1000000),
  expiresAt: z.string().datetime().nullable().optional(),
  note: z.string().trim().max(120).optional().default(''),
});

const codeRow = (c) => {
  const now = new Date();
  let state = 'active';
  if (!c.active) state = 'off';
  else if (c.expiresAt && c.expiresAt < now) state = 'expired';
  else if (c.usedCount >= c.maxUses) state = 'full';
  return { id: c.id, code: c.code, days: c.days, maxUses: c.maxUses, usedCount: c.usedCount, expiresAt: c.expiresAt, active: c.active, note: c.note, createdAt: c.createdAt, state };
};

const listCodes = asyncHandler(async (req, res) => {
  const rows = await prisma.redeemCode.findMany({ orderBy: { createdAt: 'desc' }, take: 500 });
  res.json({ codes: rows.map(codeRow) });
});

const createCode = asyncHandler(async (req, res) => {
  const { days, maxUses, note } = req.body;
  const expiresAt = req.body.expiresAt ? new Date(req.body.expiresAt) : null;
  if (expiresAt && expiresAt < new Date()) throw new HttpError(400, 'Expiry date is in the past');
  let code = req.body.code;
  const generated = !code;
  for (let i = 0; i < 5; i++) {
    if (generated) code = randomCode(8);
    try {
      const c = await prisma.redeemCode.create({ data: { code, days, maxUses, expiresAt, note } });
      return res.status(201).json({ code: codeRow(c) });
    } catch (e) {
      if (e.code === 'P2002') {
        if (!generated) throw new HttpError(409, 'This code already exists');
        continue; // random clash, try another
      }
      throw e;
    }
  }
  throw new HttpError(500, 'Could not make a unique code, try again');
});

const toggleSchema = z.object({ active: z.boolean() });
const toggleCode = asyncHandler(async (req, res) => {
  const c = await prisma.redeemCode.update({ where: { id: req.params.id }, data: { active: req.body.active } });
  res.json({ code: codeRow(c) });
});

const removeCode = asyncHandler(async (req, res) => {
  await prisma.redeemCode.delete({ where: { id: req.params.id } }); // its use history goes with it; PRO already given stays
  res.json({ success: true });
});

const codeUses = asyncHandler(async (req, res) => {
  const uses = await prisma.redeemUse.findMany({ where: { codeId: req.params.id }, orderBy: { usedAt: 'desc' }, take: 500, include: { user: { select: { id: true, name: true, email: true } } } });
  res.json({ uses: uses.map((x) => ({ usedAt: x.usedAt, userId: x.user.id, name: x.user.name, email: x.user.email })) });
});

module.exports = { overview, listUsers, usersQuery, suspend, suspendSchema, removeUser, listCodes, createCode, createSchema, toggleCode, toggleSchema, removeCode, codeUses };
