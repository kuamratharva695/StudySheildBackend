const { z } = require('zod');
const prisma = require('../db');
const config = require('../config');
const { HttpError, asyncHandler } = require('../middleware/error');
const { session } = require('../services/format');
const { getStats, isPro } = require('../services/stats');

const startSchema = z.object({
  mode: z.enum(['pomodoro', 'stopwatch', 'timer']),
  duration: z.number().int().min(0).max(1440), // minutes (rounded up on the client for short sessions)
  durationSeconds: z.number().int().min(10).max(86400).optional(), // exact length; the minimum custom timer is 10 seconds
  strictLock: z.boolean().optional().default(false),
  blockedApps: z.array(z.string().max(200)).max(500).optional().default([]),
});
const endSchema = z.object({
  sessionId: z.string().min(1),
  totalFocusSeconds: z.number().int().min(0).max(86400),
  emergencyUnlock: z.boolean().optional().default(false),
});
const historySchema = z.object({ days: z.coerce.number().int().min(1).max(365).optional().default(7) });

const start = asyncHandler(async (req, res) => {
  const { mode, strictLock } = req.body;
  const duration = Math.max(req.body.duration, req.body.durationSeconds ? Math.ceil(req.body.durationSeconds / 60) : 0);
  if (strictLock && !(await isPro(req.userId))) throw new HttpError(403, 'Strict Mode is a PRO feature. Upgrade to PRO.', 'PRO_REQUIRED');
  const s = await prisma.focusSession.create({ data: { userId: req.userId, mode, duration, strictLock } });
  res.status(201).json({ sessionId: s.id, session: session(s) });
});

const end = asyncHandler(async (req, res) => {
  const s = await prisma.focusSession.findFirst({ where: { id: req.body.sessionId, userId: req.userId } });
  if (!s) throw new HttpError(404, 'Session not found');
  let secs = req.body.totalFocusSeconds;
  if (s.mode !== 'stopwatch') secs = Math.min(secs, s.duration * 60 + 60); // can't exceed planned time (short sessions are rounded up to 1 minute)
  const u = await prisma.focusSession.update({ where: { id: s.id }, data: { focusSeconds: secs, emergencyUnlock: req.body.emergencyUnlock } });
  await prisma.strictLock.updateMany({ where: { userId: req.userId, active: true }, data: { active: false } });
  const st = await getStats(req.userId);
  res.json({ session: session(u), streak: st.streak });
});

const history = asyncHandler(async (req, res) => {
  const since = new Date(Date.now() - req.query.days * 86400000);
  const list = await prisma.focusSession.findMany({ where: { userId: req.userId, createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, take: 2000 });
  res.json(list.map(session));
});

const stats = asyncHandler(async (req, res) => res.json(await getStats(req.userId)));

module.exports = { start, end, history, stats, startSchema, endSchema, historySchema };
