const { z } = require('zod');
const prisma = require('../db');
const { HttpError, asyncHandler } = require('../middleware/error');

const createSchema = z.object({ name: z.string().trim().min(1).max(60), duration: z.number().int().min(5).max(480).optional().default(60) });
const idSchema = z.object({ roomId: z.string().min(1) });
const boardSchema = z.object({ filter: z.enum(['global', 'weekly']).optional().default('global') });

const endsAt = (r) => new Date(r.startedAt.getTime() + r.duration * 60000);

async function shape(room, userId) {
  const ids = room.members.map((m) => m.userId);
  const agg = ids.length
    ? await prisma.focusSession.aggregate({ where: { userId: { in: ids }, createdAt: { gte: room.startedAt } }, _sum: { focusSeconds: true } })
    : { _sum: { focusSeconds: 0 } };
  return { id: room.id, name: room.name, members: ids.length, totalFocus: agg._sum.focusSeconds || 0, duration: room.duration, startedAt: room.startedAt, joined: ids.includes(userId) };
}

async function liveRoom(id) {
  const room = await prisma.room.findUnique({ where: { id }, include: { members: true } });
  if (!room || !room.isLive || endsAt(room) < new Date()) throw new HttpError(404, 'Room not found or ended');
  return room;
}

const list = asyncHandler(async (req, res) => {
  const rooms = await prisma.room.findMany({ where: { isLive: true }, include: { members: true }, orderBy: { createdAt: 'desc' }, take: 100 });
  const now = new Date();
  const ended = rooms.filter((r) => endsAt(r) < now).map((r) => r.id);
  if (ended.length) await prisma.room.updateMany({ where: { id: { in: ended } }, data: { isLive: false } });
  const live = rooms.filter((r) => !ended.includes(r.id));
  res.json(await Promise.all(live.map((r) => shape(r, req.userId))));
});

const create = asyncHandler(async (req, res) => {
  const created = await prisma.room.create({ data: { name: req.body.name, duration: req.body.duration, creatorId: req.userId } });
  await prisma.roomMember.create({ data: { roomId: created.id, userId: req.userId } });
  const room = await prisma.room.findUnique({ where: { id: created.id }, include: { members: true } });
  res.status(201).json(await shape(room, req.userId));
});

const join = asyncHandler(async (req, res) => {
  await liveRoom(req.body.roomId);
  await prisma.roomMember.upsert({ where: { roomId_userId: { roomId: req.body.roomId, userId: req.userId } }, update: {}, create: { roomId: req.body.roomId, userId: req.userId } });
  res.json(await shape(await liveRoom(req.body.roomId), req.userId));
});

const leave = asyncHandler(async (req, res) => {
  await prisma.roomMember.deleteMany({ where: { roomId: req.body.roomId, userId: req.userId } });
  res.json({ success: true });
});

const num = (v) => Number(v && typeof v === 'object' ? (v.$numberLong ?? v.$numberInt ?? 0) : v);
const oid = (v) => (v && v.$oid ? v.$oid : String(v));

const leaderboard = asyncHandler(async (req, res) => {
  const match = req.query.filter === 'weekly' ? [{ $match: { createdAt: { $gte: { $date: new Date(Date.now() - 7 * 86400000).toISOString() } } } }] : [];
  const rows = await prisma.focusSession.aggregateRaw({
    pipeline: [...match, { $group: { _id: '$userId', total: { $sum: '$focusSeconds' } } }, { $match: { total: { $gt: 0 } } }, { $sort: { total: -1 } }, { $limit: 50 }],
  });
  const g = rows.map((r) => ({ userId: oid(r._id), total: num(r.total) }));
  const users = await prisma.user.findMany({ where: { id: { in: g.map((x) => x.userId) } }, select: { id: true, name: true, photo: true } });
  const byId = new Map(users.map((u) => [u.id, u]));
  res.json(g.filter((x) => byId.has(x.userId)).map((x, i) => ({ rank: i + 1, userId: x.userId, name: byId.get(x.userId).name, photo: byId.get(x.userId).photo, totalFocus: x.total })));
});

module.exports = { list, create, join, leave, leaderboard, createSchema, idSchema, boardSchema };
