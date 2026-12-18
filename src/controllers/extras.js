const { z } = require('zod');
const prisma = require('../db');
const { HttpError, asyncHandler } = require('../middleware/error');
const { getStats, isPro } = require('../services/stats');

// ---------- 2. Onboarding ----------
const str = z.string().trim().max(120).optional();
const onboardingSchema = z.object({
  hear: str, exam: str, distraction: str, screenTime: str, phoneProblems: str, remember: str, studyGoal: str, schedule: str,
  studyTime: z.number().int().min(5).max(720).optional(),
  completed: z.boolean().optional(),
});
const obShape = (o) => ({
  hear: o?.hear ?? null, exam: o?.exam ?? null, distraction: o?.distraction ?? null, screenTime: o?.screenTime ?? null, phoneProblems: o?.phoneProblems ?? null,
  remember: o?.remember ?? null, studyGoal: o?.studyGoal ?? null, schedule: o?.schedule ?? null, studyTime: o?.studyTime ?? null, completed: o?.completed ?? false,
});
const saveOnboarding = asyncHandler(async (req, res) => {
  const data = Object.fromEntries(Object.entries(req.body).filter(([, v]) => v !== undefined));
  const o = await prisma.onboarding.upsert({ where: { userId: req.userId }, update: data, create: { userId: req.userId, ...data } });
  res.json(obShape(o));
});
const getOnboarding = asyncHandler(async (req, res) => res.json(obShape(await prisma.onboarding.findUnique({ where: { userId: req.userId } }))));

// ---------- 10. Settings ----------
const bool = z.boolean().optional();
const settingsSchema = z.object({ strictLock: bool, blockApps: bool, blockNotifications: bool, studySchedule: bool, youtubeStudyMode: bool, internetProtection: bool, uninstallProtection: bool, sound: bool, blockSplitScreen: bool, blockFloatingWindow: bool });
const KEYS = ['strictLock', 'blockApps', 'blockNotifications', 'studySchedule', 'youtubeStudyMode', 'internetProtection', 'uninstallProtection', 'sound', 'blockSplitScreen', 'blockFloatingWindow'];
const DEF = { strictLock: false, blockApps: true, blockNotifications: false, studySchedule: false, youtubeStudyMode: false, internetProtection: false, uninstallProtection: false, sound: true, blockSplitScreen: false, blockFloatingWindow: false };
const stShape = (s) => Object.fromEntries(KEYS.map((k) => [k, s ? s[k] : DEF[k]]));
const getSettings = asyncHandler(async (req, res) => res.json(stShape(await prisma.settings.findUnique({ where: { userId: req.userId } }))));
const saveSettings = asyncHandler(async (req, res) => {
  const data = Object.fromEntries(Object.entries(req.body).filter(([, v]) => v !== undefined));
  // Strict Mode is PRO only: a free user can never switch it on (the app also opens the Upgrade screen)
  if (data.strictLock === true && !(await isPro(req.userId))) throw new HttpError(403, 'Strict Mode is a PRO feature. Upgrade to PRO.', 'PRO_REQUIRED');
  const lock = await prisma.strictLock.findUnique({ where: { userId: req.userId } });
  if (lock && lock.active && lock.endsAt > new Date() && (data.strictLock === false || data.uninstallProtection === false || data.blockSplitScreen === false || data.blockFloatingWindow === false)) {
    throw new HttpError(403, 'Strict Lock is active. Settings are locked until the timer ends.');
  }
  const s = await prisma.settings.upsert({ where: { userId: req.userId }, update: data, create: { userId: req.userId, ...data } });
  res.json(stShape(s));
});

// ---------- 4. Strict Lock ON / OFF ----------
const lockShape = (l) => {
  const rem = l && l.active && l.endsAt ? Math.max(0, Math.round((l.endsAt - Date.now()) / 1000)) : 0;
  return { active: !!(l && l.active && rem > 0), endsAt: l && l.active ? l.endsAt : null, remainingSeconds: rem, sessionId: l ? l.sessionId : null };
};
const lockOnSchema = z.object({ sessionId: z.string().min(1) });
const lockOffSchema = z.object({ sessionId: z.string().optional(), emergency: z.boolean().optional().default(false) });
const strictOn = asyncHandler(async (req, res) => {
  if (!(await isPro(req.userId))) throw new HttpError(403, 'Strict Mode is a PRO feature. Upgrade to PRO.', 'PRO_REQUIRED');
  const s = await prisma.focusSession.findFirst({ where: { id: req.body.sessionId, userId: req.userId } });
  if (!s) throw new HttpError(404, 'Session not found');
  const endsAt = new Date(s.createdAt.getTime() + s.duration * 60000);
  if (s.mode === 'stopwatch' || endsAt <= new Date()) throw new HttpError(400, 'Strict Lock needs a running timer session');
  await prisma.focusSession.update({ where: { id: s.id }, data: { strictLock: true } });
  const l = await prisma.strictLock.upsert({ where: { userId: req.userId }, update: { active: true, sessionId: s.id, startedAt: new Date(), endsAt }, create: { userId: req.userId, active: true, sessionId: s.id, startedAt: new Date(), endsAt } });
  res.json(lockShape(l));
});
const strictOff = asyncHandler(async (req, res) => {
  const l = await prisma.strictLock.findUnique({ where: { userId: req.userId } });
  if (!l || !l.active) return res.json({ active: false, remainingSeconds: 0, emergencyUnlock: false });
  const running = l.endsAt > new Date();
  if (running && !req.body.emergency) throw new HttpError(403, `Strict Lock is ON until ${l.endsAt.toISOString()}. Only Emergency Unlock is allowed.`);
  if (running && req.body.emergency && l.sessionId) await prisma.focusSession.updateMany({ where: { id: l.sessionId, userId: req.userId }, data: { emergencyUnlock: true } });
  await prisma.strictLock.update({ where: { userId: req.userId }, data: { active: false } });
  res.json({ active: false, remainingSeconds: 0, emergencyUnlock: running });
});
const strictStatus = asyncHandler(async (req, res) => {
  const l = await prisma.strictLock.findUnique({ where: { userId: req.userId } });
  if (l && l.active && l.endsAt <= new Date()) await prisma.strictLock.update({ where: { userId: req.userId }, data: { active: false } });
  res.json(lockShape(l));
});

// ---------- 5. Blocked log ("Stay in Focus" popup) ----------
const ev = z.object({ packageName: z.string().min(1).max(200), appName: z.string().max(100).optional().default(''), reason: z.string().max(200).optional().default(''), action: z.enum(['blocked', 'stay_in_focus']).optional().default('blocked'), at: z.string().optional() });
const blockedSchema = z.union([z.object({ events: z.array(ev).min(1).max(100) }), ev.transform((e) => ({ events: [e] }))]);
const logBlocked = asyncHandler(async (req, res) => {
  const data = req.body.events.map((e) => ({ userId: req.userId, packageName: e.packageName, appName: e.appName || e.packageName, reason: e.reason, action: e.action, createdAt: e.at && !isNaN(Date.parse(e.at)) ? new Date(e.at) : new Date() }));
  await prisma.blockedLog.createMany({ data });
  res.status(201).json({ success: true, saved: data.length });
});
const blockedQuery = z.object({ days: z.coerce.number().int().min(1).max(90).optional().default(7) });
const getBlocked = asyncHandler(async (req, res) => {
  const list = await prisma.blockedLog.findMany({ where: { userId: req.userId, createdAt: { gte: new Date(Date.now() - req.query.days * 86400000) } }, orderBy: { createdAt: 'desc' }, take: 500 });
  const m = new Map();
  for (const e of list) { const k = e.packageName; m.set(k, { packageName: k, appName: e.appName, count: (m.get(k)?.count || 0) + 1 }); }
  res.json({ events: list.map((e) => ({ id: e.id, packageName: e.packageName, appName: e.appName, reason: e.reason, action: e.action, createdAt: e.createdAt })), summary: [...m.values()].sort((a, b) => b.count - a.count) });
});

// ---------- 8. Achievements ----------
const DEFS = [
  { key: 'first_focus', title: 'First Focus', subtitle: '30 Minutes Completed', hint: 'Study 30 minutes in one session' },
  { key: 'streak_7', title: '7 Day Streak', subtitle: 'Unlocked', hint: 'Study at least 1 minute a day, 7 days in a row' },
  { key: 'no_distraction', title: 'No Distraction Master', subtitle: '100% Focus Score', hint: 'Finish 3 timers at 100% without Emergency Unlock' },
];
async function compute(userId) {
  const [st, sessions] = await Promise.all([getStats(userId), prisma.focusSession.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 1000 })]);
  const timed = sessions.filter((s) => s.mode !== 'stopwatch' && s.duration > 0 && s.focusSeconds >= 60);
  const planned = timed.reduce((a, s) => a + s.duration * 60, 0);
  const done = timed.reduce((a, s) => a + Math.min(s.focusSeconds, s.duration * 60), 0);
  const focusScore = planned ? Math.min(100, Math.round((100 * done) / planned)) : null;
  const clean = timed.filter((s) => !s.emergencyUnlock);
  const earned = {
    first_focus: sessions.some((s) => s.focusSeconds >= 1800),
    streak_7: st.streak >= 7,
    no_distraction: focusScore === 100 && clean.length >= 3,
  };
  const have = await prisma.milestone.findMany({ where: { userId } });
  for (const k of Object.keys(earned)) {
    if (earned[k] && !have.find((m) => m.key === k)) have.push(await prisma.milestone.create({ data: { userId, key: k } }));
  }
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const milestones = DEFS.map((d) => { const m = have.find((x) => x.key === d.key); return { ...d, unlocked: !!m, unlockedAt: m ? m.unlockedAt : null }; });
  const latest = sessions.find((s) => s.focusSeconds >= 60);
  // real numbers for the Achievements screen
  const weekAgo = new Date(Date.now() - 7 * 86400000);
  const counted = sessions.filter((s) => s.focusSeconds >= 60);
  const sum = (list) => list.reduce((a, s) => a + s.focusSeconds, 0);
  const firstEver = counted.length ? counted[counted.length - 1] : null; // sessions are newest first
  return {
    todaySeconds: sum(sessions.filter((s) => s.createdAt >= today)),
    weekSeconds: sum(sessions.filter((s) => s.createdAt >= weekAgo)),
    sessionsCount: counted.length,
    longestSessionSeconds: sessions.reduce((m, s) => Math.max(m, s.focusSeconds), 0),
    firstSessionAt: firstEver ? firstEver.createdAt : null,
    streakCountedToday: counted.some((s) => s.createdAt >= today), // today already counts for the streak
    latestSeconds: latest ? latest.focusSeconds : 0,
    streak: st.streak, totalFocusSeconds: st.total, focusScore, milestoneCount: milestones.filter((m) => m.unlocked).length, milestones,
    todayBlocks: sessions.filter((s) => s.createdAt >= today && s.focusSeconds >= 60).length, latestMinutes: latest ? Math.floor(latest.focusSeconds / 60) : 0,
  };
}
const achievements = asyncHandler(async (req, res) => res.json(await compute(req.userId)));
// ---------- 11. Milestone card (dynamic signup name) ----------
const milestoneLatest = asyncHandler(async (req, res) => {
  const u = await prisma.user.findUnique({ where: { id: req.userId }, select: { name: true } });
  const a = await compute(req.userId);
  res.json({ name: u.name, minutes: a.latestMinutes, focusScore: a.focusScore });
});

// ---------- 9. Gift ----------
const giftClaim = asyncHandler(async (req, res) => {
  const ex = await prisma.giftClaim.findUnique({ where: { userId: req.userId } });
  if (ex) return res.json({ claimed: true, alreadyClaimed: true, claimedAt: ex.claimedAt });
  const g = await prisma.giftClaim.create({ data: { userId: req.userId } });
  res.status(201).json({ claimed: true, alreadyClaimed: false, claimedAt: g.claimedAt });
});
const giftStatus = asyncHandler(async (req, res) => {
  const g = await prisma.giftClaim.findUnique({ where: { userId: req.userId } });
  res.json({ claimed: !!g, claimedAt: g ? g.claimedAt : null });
});

module.exports = { onboardingSchema, saveOnboarding, getOnboarding, settingsSchema, getSettings, saveSettings, lockOnSchema, lockOffSchema, strictOn, strictOff, strictStatus,
  blockedSchema, blockedQuery, logBlocked, getBlocked, achievements, milestoneLatest, giftClaim, giftStatus };
