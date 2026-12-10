const { z } = require('zod');
const prisma = require('../db');
const config = require('../config');
const { HttpError, asyncHandler } = require('../middleware/error');
const { blocklist, schedule } = require('../services/format');
const { isPro } = require('../services/stats');

const saveSchema = z.object({
  apps: z.array(z.object({ packageName: z.string().min(1).max(200), name: z.string().max(200).optional(), limitMinutes: z.number().int().min(0).max(1440).optional().default(0), limitOnly: z.boolean().optional() })).max(500),
  reelsBlock: z.boolean().optional().default(false),
  websiteBlock: z.boolean().optional().default(false),
  notificationBlock: z.boolean().optional().default(false),
  extra: z.object({
    reels: z.object({ instagram: z.boolean(), youtube: z.boolean(), snapchat: z.boolean(), facebook: z.boolean() }).partial().optional().default({}),
    websites: z.array(z.string().max(253)).max(500).optional().default([]),
    notificationApps: z.array(z.string().max(200)).max(500).optional().default([]),
    strictWebsite: z.boolean().optional().default(false),
  }).optional().default({}),
});

const save = asyncHandler(async (req, res) => {
  const b = req.body;
  if (config.enforceFreeLimits && b.apps.length > config.freeAppLimit && !(await isPro(req.userId))) throw new HttpError(403, `Free plan allows ${config.freeAppLimit} apps. Upgrade to PRO.`);
  const data = { appsJson: b.apps, reelsBlock: b.reelsBlock, websiteBlock: b.websiteBlock, notificationBlock: b.notificationBlock, extraJson: b.extra };
  const row = await prisma.blocklist.upsert({ where: { userId: req.userId }, update: data, create: { userId: req.userId, ...data } });
  res.json(blocklist(row));
});

const get = asyncHandler(async (req, res) => {
  res.json(blocklist(await prisma.blocklist.findUnique({ where: { userId: req.userId } })));
});

// ---------- schedules ----------
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:mm');
const scheduleSchema = z.object({
  day: z.number().int().min(1).max(7),
  startTime: time,
  endTime: time,
  repeat: z.enum(['weekly', 'daily']).optional().default('weekly'),
  blockedApps: z.array(z.string().max(200)).max(500).optional().default([]),
}).refine((v) => v.endTime > v.startTime, { message: 'endTime must be after startTime', path: ['endTime'] });

const createSchedule = asyncHandler(async (req, res) => {
  const count = await prisma.schedule.count({ where: { userId: req.userId } });
  if (config.enforceFreeLimits && count >= config.freeScheduleLimit && !(await isPro(req.userId))) throw new HttpError(403, `Free plan allows ${config.freeScheduleLimit} schedule. Upgrade to PRO.`);
  const { day, startTime, endTime, repeat, blockedApps } = req.body;
  const s = await prisma.schedule.create({ data: { userId: req.userId, day, startTime, endTime, repeat, blockedAppsJson: blockedApps } });
  res.status(201).json(schedule(s));
});
const listSchedules = asyncHandler(async (req, res) => {
  const l = await prisma.schedule.findMany({ where: { userId: req.userId }, orderBy: [{ day: 'asc' }, { startTime: 'asc' }] });
  res.json(l.map(schedule));
});
const deleteSchedule = asyncHandler(async (req, res) => {
  const r = await prisma.schedule.deleteMany({ where: { id: req.params.id, userId: req.userId } });
  if (!r.count) throw new HttpError(404, 'Schedule not found');
  res.json({ success: true });
});

const CATALOG = [
  { key: 'moj', name: 'Moj', packageName: 'in.mohalla.video' },
  { key: 'facebook', name: 'Facebook', packageName: 'com.facebook.katana' },
  { key: 'reddit', name: 'Reddit', packageName: 'com.reddit.frontpage' },
  { key: 'snapchat', name: 'Snapchat', packageName: 'com.snapchat.android' },
  { key: 'youtube', name: 'YouTube', packageName: 'com.google.android.youtube' },
];
const catalog = asyncHandler(async (req, res) => res.json(CATALOG));

module.exports = { catalog, save, get, saveSchema, scheduleSchema, createSchedule, listSchedules, deleteSchedule };
