const { z } = require('zod');
const prisma = require('../db');
const config = require('../config');
const { HttpError, asyncHandler } = require('../middleware/error');
const { sendPush } = require('../services/fcm');

const sendSchema = z.object({ title: z.string().trim().min(1).max(100), body: z.string().trim().min(1).max(300), userId: z.string().optional() });

const send = asyncHandler(async (req, res) => {
  const target = req.body.userId || req.userId;
  if (target !== req.userId && !config.adminEmails.includes((req.userEmail || '').toLowerCase())) throw new HttpError(403, 'Only admins can notify other users');
  const u = await prisma.user.findUnique({ where: { id: target }, select: { fcmToken: true } });
  if (!u) throw new HttpError(404, 'User not found');
  const r = await sendPush(u.fcmToken, req.body.title, req.body.body);
  if (r.invalidToken) await prisma.user.update({ where: { id: target }, data: { fcmToken: null } });
  res.json({ success: true, sent: r.sent ? 1 : 0, note: r.sent ? undefined : r.reason });
});
module.exports = { send, sendSchema };
