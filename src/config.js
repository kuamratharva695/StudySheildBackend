require('dotenv').config();

const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  jwtSecret: process.env.JWT_SECRET,
  cashfree: {
    appId: process.env.CASHFREE_APP_ID || '',
    secretKey: process.env.CASHFREE_SECRET_KEY || '',
    env: process.env.CASHFREE_ENV === 'production' ? 'production' : 'sandbox', // sandbox = test, production = live
    // Cashfree needs a 10-digit phone for every order. The app does not ask for one, so this neutral number is used (the customer can still type their own on the payment page).
    defaultPhone: /^[6-9]\d{9}$/.test(process.env.CASHFREE_DEFAULT_PHONE || '') ? process.env.CASHFREE_DEFAULT_PHONE : '9999999999',
  },
  publicApiUrl: (process.env.PUBLIC_API_URL || 'http://localhost:3000/api').replace(/\/$/, ''),
  // Mock payments (fake "paid") exist only for development. They are ALWAYS off with live Cashfree keys.
  mockPayments: process.env.MOCK_PAYMENTS === 'true' && process.env.CASHFREE_ENV !== 'production',
  allowUnverifiedPlay: process.env.ALLOW_UNVERIFIED_PLAY === 'true',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  firebase: { path: process.env.FIREBASE_SERVICE_ACCOUNT_PATH || '', base64: process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 || '' },
  adminKey: process.env.ADMIN_KEY || '', // secret for the /admin panel. Empty = panel is switched off
  adminEmails: (process.env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  tzOffsetMin: parseInt(process.env.STREAK_TZ_OFFSET_MIN || '330', 10),
  enforceFreeLimits: process.env.ENFORCE_FREE_LIMITS === 'true',
  freeAppLimit: 3,
  freeScheduleLimit: 1,
  plans: { pro_1month: { amount: 1, days: 30, autoPay: false }, monthly: { amount: 99, days: 30 }, yearly: { amount: 999, days: 365 }, lifetime: { amount: 1999, days: null } },
};

if (process.env.MOCK_PAYMENTS === 'true' && process.env.CASHFREE_ENV === 'production') console.warn('WARNING: MOCK_PAYMENTS=true is ignored because CASHFREE_ENV=production');
if (!config.jwtSecret || config.jwtSecret.length < 16) {
  console.error('FATAL: set JWT_SECRET (min 16 chars) in .env');
  process.exit(1);
}
module.exports = config;
