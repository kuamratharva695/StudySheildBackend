const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { z } = require('zod');
const prisma = require('../db');
const config = require('../config');
const { HttpError, asyncHandler } = require('../middleware/error');
const { publicUser } = require('../services/format');

const sign = (id) => jwt.sign({ sub: id }, config.jwtSecret, { expiresIn: '30d' });
const SUSPENDED_MSG = 'Your ID is suspended';
const checkSuspended = (u) => { if (u && u.suspended) throw new HttpError(403, SUSPENDED_MSG, 'SUSPENDED'); };
const resp = (u) => ({ token: sign(u.id), user: publicUser(u) });

const registerSchema = z.object({ name: z.string().trim().min(1).max(80), email: z.string().trim().toLowerCase().email().max(200), password: z.string().min(6).max(72) });
const loginSchema = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(72) });
const guestSchema = z.object({ deviceId: z.string().regex(/^[A-Za-z0-9_-]{10,100}$/), restoreOnly: z.boolean().optional() });
const googleSchema = z.object({ idToken: z.string().min(10) });

const register = asyncHandler(async (req, res) => {
  const { name, email, password } = req.body;
  if (await prisma.user.findUnique({ where: { email } })) throw new HttpError(409, 'Email already registered');
  const u = await prisma.user.create({ data: { name, email, passwordHash: await bcrypt.hash(password, 10) } });
  res.status(201).json(resp(u));
});

const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const u = await prisma.user.findUnique({ where: { email } });
  if (!u || !(await bcrypt.compare(password, u.passwordHash))) throw new HttpError(401, 'Invalid email or password');
  checkSuspended(u);
  res.json(resp(u));
});

const google = asyncHandler(async (req, res) => {
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(req.body.idToken)}`);
  if (!r.ok) throw new HttpError(401, 'Invalid Google token');
  const g = await r.json();
  if (config.googleClientId && g.aud !== config.googleClientId) throw new HttpError(401, 'Google token audience mismatch');
  if (!g.email || String(g.email_verified) !== 'true') throw new HttpError(401, 'Google email not verified');
  const email = g.email.toLowerCase();
  let u = await prisma.user.findUnique({ where: { email } });
  checkSuspended(u);
  if (!u) {
    u = await prisma.user.create({ data: { name: g.name || email.split('@')[0], email, photo: g.picture || '', passwordHash: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10) } });
  }
  res.json(resp(u));
});

// "Skip & continue": anonymous account tied to the phone's random device id (name "Hero")
const guest = asyncHandler(async (req, res) => {
  const email = `guest_${req.body.deviceId.toLowerCase()}@guest.studylock.app`;
  let u = await prisma.user.findUnique({ where: { email } });
  // restoreOnly: used right after a reinstall. Log in if this phone already has a guest account, otherwise 404 (never creates one).
  checkSuspended(u);
  if (!u && req.body.restoreOnly) throw new HttpError(404, 'No account for this phone');
  if (!u) u = await prisma.user.create({ data: { name: 'Hero', email, passwordHash: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10) } });
  res.json(resp(u));
});

const me = asyncHandler(async (req, res) => {
  const u = await prisma.user.findUnique({ where: { id: req.userId } });
  res.json({ user: publicUser(u) });
});

module.exports = { guest, guestSchema, register, login, google, me, registerSchema, loginSchema, googleSchema };
