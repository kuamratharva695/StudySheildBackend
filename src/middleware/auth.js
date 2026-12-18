const jwt = require('jsonwebtoken');
const config = require('../config');
const prisma = require('../db');
const { HttpError, asyncHandler } = require('./error');

module.exports = asyncHandler(async (req, res, next) => {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) throw new HttpError(401, 'Unauthorized');
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    throw new HttpError(401, 'Unauthorized');
  }
  const u = await prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, email: true, suspended: true } });
  if (!u) throw new HttpError(401, 'Unauthorized');
  if (u.suspended) throw new HttpError(403, 'Your ID is suspended', 'SUSPENDED');
  req.userId = u.id;
  req.userEmail = u.email;
  next();
});
