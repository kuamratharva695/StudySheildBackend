const { z } = require('zod');
const prisma = require('../db');
const { asyncHandler } = require('../middleware/error');
const { publicUser } = require('../services/format');

const updateSchema = z.object({ name: z.string().trim().min(1).max(80), photo: z.string().trim().max(500).optional().default('') }).refine((v) => v.photo === '' || /^https?:\/\//.test(v.photo), { message: 'photo must be an http(s) URL', path: ['photo'] });
const fcmSchema = z.object({ token: z.string().min(10).max(500) });

const profile = asyncHandler(async (req, res) => {
  res.json({ user: publicUser(await prisma.user.findUnique({ where: { id: req.userId } })) });
});
const update = asyncHandler(async (req, res) => {
  const u = await prisma.user.update({ where: { id: req.userId }, data: { name: req.body.name, photo: req.body.photo } });
  res.json({ user: publicUser(u) });
});
const remove = asyncHandler(async (req, res) => {
  await prisma.user.delete({ where: { id: req.userId } });
  res.json({ success: true });
});
const saveFcm = asyncHandler(async (req, res) => {
  await prisma.user.update({ where: { id: req.userId }, data: { fcmToken: req.body.token } });
  res.json({ success: true });
});
module.exports = { profile, update, remove, saveFcm, updateSchema, fcmSchema };
