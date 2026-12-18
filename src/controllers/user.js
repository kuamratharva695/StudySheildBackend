const { z } = require('zod');
const prisma = require('../db');
const { asyncHandler } = require('../middleware/error');
const { publicUser } = require('../services/format');

const updateSchema = z.object({ name: z.string().trim().min(1).max(80), photo: z.string().trim().max(500).optional().default('') }).refine((v) => v.photo === '' || /^https?:\/\//.test(v.photo), { message: 'photo must be an http(s) URL', path: ['photo'] });
const PERMS = ['restricted', 'oemAutostart', 'battery', 'accessibility', 'usage', 'overlay', 'notificationListener', 'notifications'];
const permSchema = z.object({ granted: z.array(z.enum(PERMS)).max(20) });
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
// The app tells us which permissions the user allowed, so a later login with the same Gmail does not ask for them again.
const savePerms = asyncHandler(async (req, res) => {
  const granted = [...new Set(req.body.granted)];
  await prisma.user.update({ where: { id: req.userId }, data: { permissions: granted } });
  res.json({ success: true, granted });
});
const getPerms = asyncHandler(async (req, res) => {
  const u = await prisma.user.findUnique({ where: { id: req.userId }, select: { permissions: true } });
  res.json({ granted: Array.isArray(u && u.permissions) ? u.permissions : [] });
});
const saveFcm = asyncHandler(async (req, res) => {
  await prisma.user.update({ where: { id: req.userId }, data: { fcmToken: req.body.token } });
  res.json({ success: true });
});
module.exports = { profile, update, remove, saveFcm, savePerms, getPerms, permSchema, updateSchema, fcmSchema };
