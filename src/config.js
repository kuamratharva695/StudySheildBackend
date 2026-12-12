require('dotenv').config();

const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  jwtSecret: process.env.JWT_SECRET,
  payu: {
    key: process.env.PAYU_MERCHANT_KEY || '',
    salt: process.env.PAYU_SALT || '',
    baseUrl: process.env.PAYU_BASE_URL || 'https://test.payu.in',
  },
  publicApiUrl: (process.env.PUBLIC_API_URL || 'http://localhost:3000/api').replace(/\/$/, ''),
  mockPayments: process.env.MOCK_PAYMENTS === 'true',
  allowUnverifiedPlay: process.env.ALLOW_UNVERIFIED_PLAY === 'true',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  firebase: { path: process.env.FIREBASE_SERVICE_ACCOUNT_PATH || '', base64: process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 || '' },
  adminEmails: (process.env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  tzOffsetMin: parseInt(process.env.STREAK_TZ_OFFSET_MIN || '330', 10),
  enforceFreeLimits: process.env.ENFORCE_FREE_LIMITS === 'true',
  freeAppLimit: 3,
  freeScheduleLimit: 1,
  plans: { pro_1month: { amount: 1, days: 30, autoPay: false }, monthly: { amount: 99, days: 30 }, yearly: { amount: 999, days: 365 }, lifetime: { amount: 1999, days: null } },
};

if (!config.jwtSecret || config.jwtSecret.length < 16) {
  console.error('FATAL: set JWT_SECRET (min 16 chars) in .env');
  process.exit(1);
}
module.exports = config;
