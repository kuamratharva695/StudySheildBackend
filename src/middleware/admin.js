const crypto = require('crypto');
const config = require('../config');
const { HttpError, asyncHandler } = require('./error');

const hash = (s) => crypto.createHash('sha256').update(String(s)).digest();

/** Admin panel guard. The panel sends the secret in the "x-admin-key" header; it is compared with ADMIN_KEY from the environment. */
module.exports = asyncHandler(async (req, res, next) => {
  if (!config.adminKey || config.adminKey.length < 8) throw new HttpError(503, 'Admin panel is off. Set ADMIN_KEY (min 8 characters) in the server environment.');
  const given = req.get('x-admin-key') || '';
  if (!crypto.timingSafeEqual(hash(given), hash(config.adminKey))) throw new HttpError(401, 'Wrong admin key');
  next();
});
