const fs = require('fs');
const jwt = require('jsonwebtoken');
const config = require('../config');

let sa = null;
let cached = { token: null, exp: 0 };

function loadServiceAccount() {
  if (sa !== null) return sa || null;
  try {
    if (config.firebase.base64) sa = JSON.parse(Buffer.from(config.firebase.base64, 'base64').toString('utf8'));
    else if (config.firebase.path) sa = JSON.parse(fs.readFileSync(config.firebase.path, 'utf8'));
    else sa = false;
  } catch (e) {
    console.error('Firebase service account invalid:', e.message);
    sa = false;
  }
  return sa || null;
}

async function accessToken(account) {
  if (cached.token && Date.now() < cached.exp - 60000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const assertion = jwt.sign(
    { iss: account.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 },
    account.private_key,
    { algorithm: 'RS256' }
  );
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
  });
  const j = await r.json();
  if (!r.ok) throw new Error('FCM auth failed: ' + (j.error_description || j.error));
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return cached.token;
}

/** FCM HTTP v1. Returns { sent, invalidToken, reason } */
async function sendPush(deviceToken, title, body) {
  const account = loadServiceAccount();
  if (!account) return { sent: false, reason: 'Firebase service account not configured' };
  if (!deviceToken) return { sent: false, reason: 'User has no device token' };
  const at = await accessToken(account);
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${at}` },
    body: JSON.stringify({ message: { token: deviceToken, notification: { title, body }, android: { priority: 'HIGH' } } }),
  });
  if (r.ok) return { sent: true };
  const j = await r.json().catch(() => ({}));
  const code = j.error && j.error.details && j.error.details[0] && j.error.details[0].errorCode;
  return { sent: false, invalidToken: code === 'UNREGISTERED' || r.status === 404, reason: (j.error && j.error.message) || `FCM error ${r.status}` };
}
module.exports = { sendPush };
