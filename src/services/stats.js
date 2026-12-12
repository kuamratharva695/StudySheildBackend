const prisma = require('../db');
const config = require('../config');

const DAY = 86400000;
<<<<<<< HEAD
const MIN_COUNT_SECONDS = 60; // sessions shorter than this are stored but not counted for streak / milestones / focus score
=======
>>>>>>> 3feda350acc954b87803260195aae795a5a6fc95
const dayKey = (d) => new Date(d.getTime() + config.tzOffsetMin * 60000).toISOString().slice(0, 10);

/** today/week/total in seconds + streak.
 *  streak = consecutive days (ending today or yesterday) with focus, minus emergency unlocks inside that streak (min 0). */
async function getStats(userId) {
  const now = new Date();
  const [sessions, total] = await Promise.all([
    prisma.focusSession.findMany({ where: { userId, createdAt: { gte: new Date(now - 400 * DAY) } }, select: { createdAt: true, focusSeconds: true, emergencyUnlock: true } }),
    prisma.focusSession.aggregate({ where: { userId }, _sum: { focusSeconds: true } }),
  ]);
  let today = 0, week = 0;
  const days = new Set();
  const emerg = new Map();
  for (const s of sessions) {
    const k = dayKey(s.createdAt);
    if (k === dayKey(now)) today += s.focusSeconds;
    if (now - s.createdAt < 7 * DAY) week += s.focusSeconds;
<<<<<<< HEAD
    if (s.focusSeconds >= MIN_COUNT_SECONDS) days.add(k); // sessions under 1 minute never count for the streak
=======
    if (s.focusSeconds > 0) days.add(k);
>>>>>>> 3feda350acc954b87803260195aae795a5a6fc95
    if (s.emergencyUnlock) emerg.set(k, (emerg.get(k) || 0) + 1);
  }
  let streak = 0, penalty = 0;
  let cur = new Date(now);
  if (!days.has(dayKey(cur))) cur = new Date(cur - DAY);
  while (days.has(dayKey(cur))) {
    streak++;
    penalty += emerg.get(dayKey(cur)) || 0;
    cur = new Date(cur - DAY);
  }
  return { today, week, total: total._sum.focusSeconds || 0, streak: Math.max(0, streak - penalty) };
}

async function isPro(userId) {
  const s = await prisma.subscription.findUnique({ where: { userId } });
  return !!s && (s.status === 'active' || s.status === 'cancelled') && (!s.expiry || s.expiry > new Date());
}

module.exports = { getStats, isPro };
