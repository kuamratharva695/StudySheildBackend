const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const A = require('../controllers/auth');
const U = require('../controllers/user');
const F = require('../controllers/focus');
const B = require('../controllers/blocklist');
const R = require('../controllers/rooms');
const S = require('../controllers/subscription');
const N = require('../controllers/notifications');
const X = require('../controllers/extras');
const CF = require('../services/cashfree');
const RD = require('../controllers/redeem');
const AD = require('../controllers/admin');
const adminAuth = require('../middleware/admin');

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many attempts, try later' } });

const adminLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many wrong attempts, try later' } });
const redeemLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, keyGenerator: (req) => String(req.userId || 'x'), standardHeaders: true, legacyHeaders: false, message: { message: 'Too many tries, please wait a few minutes' } });

router.get('/health', (req, res) => res.json({ ok: true }));

// Cashfree: checkout page opened by the app's WebView, and the return page (the WebView intercepts it; the server re-verifies with Cashfree in /subscription/verify)
router.get('/cashfree/checkout', CF.checkoutPage);
router.post('/cashfree/webhook', S.webhook);
router.all('/cashfree/return', (req, res) => res.type('html').send('<h3>Payment submitted. You can return to the app.</h3>'));

// Auth
router.post('/auth/register', authLimiter, validate(A.registerSchema), A.register);
router.post('/auth/login', authLimiter, validate(A.loginSchema), A.login);
router.post('/auth/guest', authLimiter, validate(A.guestSchema), A.guest);
router.post('/auth/google', authLimiter, validate(A.googleSchema), A.google);
router.get('/auth/me', auth, A.me);

// User
router.get('/user/profile', auth, U.profile);
router.put('/user/profile', auth, validate(U.updateSchema), U.update);
router.put('/user/fcm-token', auth, validate(U.fcmSchema), U.saveFcm);
router.delete('/user', auth, U.remove);
router.put('/user/permissions', auth, validate(U.permSchema), U.savePerms);
router.get('/user/permissions', auth, U.getPerms);

// Focus
router.post('/focus/start', auth, validate(F.startSchema), F.start);
router.post('/focus/end', auth, validate(F.endSchema), F.end);
router.get('/focus/history', auth, validate(F.historySchema, 'query'), F.history);
router.get('/focus/stats', auth, F.stats);

// Onboarding, settings, strict lock, blocked log, achievements, gift
router.post('/onboarding/save', auth, validate(X.onboardingSchema), X.saveOnboarding);
router.get('/onboarding', auth, X.getOnboarding);
router.get('/settings', auth, X.getSettings);
router.put('/settings', auth, validate(X.settingsSchema), X.saveSettings);
router.post('/strict-lock/on', auth, validate(X.lockOnSchema), X.strictOn);
router.post('/strict-lock/off', auth, validate(X.lockOffSchema), X.strictOff);
router.get('/strict-lock/status', auth, X.strictStatus);
router.post('/blocked-log', auth, validate(X.blockedSchema), X.logBlocked);
router.get('/blocked-log', auth, validate(X.blockedQuery, 'query'), X.getBlocked);
router.get('/achievements', auth, X.achievements);
router.get('/milestone/latest', auth, X.milestoneLatest);
router.post('/gift/claim', auth, X.giftClaim);
router.get('/gift/status', auth, X.giftStatus);

// Blocklist
router.get('/blocklist/catalog', auth, B.catalog);
router.post('/blocklist/save', auth, validate(B.saveSchema), B.save);
router.get('/blocklist/get', auth, B.get);

// Schedule
router.post('/schedule/create', auth, validate(B.scheduleSchema), B.createSchedule);
router.get('/schedule/list', auth, B.listSchedules);
router.delete('/schedule/:id', auth, B.deleteSchedule);

// Rooms + leaderboard
router.get('/rooms', auth, R.list);
router.post('/rooms/create', auth, validate(R.createSchema), R.create);
router.post('/rooms/join', auth, validate(R.idSchema), R.join);
router.post('/rooms/leave', auth, validate(R.idSchema), R.leave);
router.get('/leaderboard', auth, validate(R.boardSchema, 'query'), R.leaderboard);

// Subscription
router.post('/subscription/create-order', auth, validate(S.orderSchema), S.createOrder);
router.post('/subscription/verify', auth, validate(S.verifySchema), S.verify);
router.get('/subscription/status', auth, S.status);
router.post('/subscription/cancel', auth, S.cancel);

// Redeem code (user side)
router.post('/redeem/apply', auth, redeemLimiter, validate(RD.applySchema), RD.apply);

// Admin panel API (secret key in the x-admin-key header). The page itself is served at /admin
router.use('/admin', adminLimiter, adminAuth);
router.get('/admin/ping', (req, res) => res.json({ ok: true }));
router.get('/admin/overview', AD.overview);
router.get('/admin/users', validate(AD.usersQuery, 'query'), AD.listUsers);
router.post('/admin/users/:id/suspend', validate(AD.suspendSchema), AD.suspend);
router.delete('/admin/users/:id', AD.removeUser);
router.get('/admin/codes', AD.listCodes);
router.post('/admin/codes', validate(AD.createSchema), AD.createCode);
router.patch('/admin/codes/:id', validate(AD.toggleSchema), AD.toggleCode);
router.delete('/admin/codes/:id', AD.removeCode);
router.get('/admin/codes/:id/uses', AD.codeUses);

// Notifications
router.post('/notifications/send', auth, validate(N.sendSchema), N.send);

module.exports = router;
