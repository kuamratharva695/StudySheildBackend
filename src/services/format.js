const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, photo: u.photo, createdAt: u.createdAt });
const session = (s) => ({ id: s.id, userId: s.userId, mode: s.mode, duration: s.duration, focusSeconds: s.focusSeconds, strictLock: s.strictLock, emergencyUnlock: s.emergencyUnlock, createdAt: s.createdAt });
const blocklist = (b) => ({
  apps: b ? b.appsJson : [],
  reelsBlock: b ? b.reelsBlock : false,
  websiteBlock: b ? b.websiteBlock : false,
  notificationBlock: b ? b.notificationBlock : false,
  extra: b ? b.extraJson : {},
});
const schedule = (s) => ({ id: s.id, day: s.day, startTime: s.startTime, endTime: s.endTime, repeat: s.repeat, blockedApps: s.blockedAppsJson });
module.exports = { publicUser, session, blocklist, schedule };
